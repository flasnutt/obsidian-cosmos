import { Mesh, PlaneGeometry, Scene, ShaderMaterial, Vector3, Vector4, type Texture, type WebGLCubeRenderTarget } from 'three';
import type { BlackHoleNode, SceneNode, SystemNode } from '../../types';
import { TAU, hashString } from '../../utils/MathUtils';
import type { Frame, Layers } from '../Renderer';
import { starTint } from '../StarRenderer';
import { BLACK_CUBE, set, type TextureGenerator } from '../TextureGenerator';
import { BLACK_HOLE_FRAGMENT, BLACK_HOLE_VERTEX, MAX_COMPANIONS } from '../shaders/blackHole';
import type { BodyView, CosmosScene } from './CosmosScene';

const STEPS = { low: 110, medium: 190, high: 300 };

interface Companion extends BodyView {
	/** Where the body really is; `position` is where its bent light makes it appear. */
	place: Vector3;
	node: SystemNode;
	distance: number;
	tilt: number;
	node0: number;
	phase: number;
}

/**
 * Position in which a body is seen, from the lens equation of a point mass: light from behind the
 * hole reaches the eye along a wider path, so the body seems pushed outwards.
 */
function appear(place: Vector3, eye: Vector3, out: Vector3): void {
	const toHole = eye.clone().negate();
	const toBody = place.clone().sub(eye);
	const lens = toHole.length();
	const source = toBody.length();
	const behind = source * Math.cos(toBody.angleTo(toHole)) - lens;
	out.copy(place);
	if (behind <= 0) return;
	const axis = toHole.cross(toBody);
	if (axis.lengthSq() < 1e-9) return;
	const angle = toBody.angleTo(eye.clone().negate());
	const ring = (2 * behind) / (lens * (lens + behind));
	const seen = (angle + Math.sqrt(angle * angle + 4 * ring)) / 2;
	out.copy(toBody).applyAxisAngle(axis.normalize(), seen - angle).add(eye);
}

/** A black hole with its disc, in front of a sky that it bends. The vault's fullest systems orbit at a safe distance. */
export class BlackHoleScene implements CosmosScene {
	readonly layers: Layers = { back: new Scene(), volume: new Scene(), main: new Scene() };
	readonly centre = new Vector3();
	readonly radius = 34;
	readonly homeDistance = 25;
	readonly closest = 2.6;
	private readonly companions: Companion[];
	private readonly screen: Mesh<PlaneGeometry, ShaderMaterial>;
	private readonly bodiesUniform = Array.from({ length: MAX_COMPANIONS }, () => new Vector4());
	private sky: WebGLCubeRenderTarget | null = null;

	constructor(
		readonly node: BlackHoleNode,
		private readonly textures: TextureGenerator,
		noise: Texture,
		systems: SystemNode[],
	) {
		this.companions = systems.map((system, i) => {
			const h = hashString(system.id);
			return {
				node: system,
				position: new Vector3(),
				place: new Vector3(),
				radius: 0.30 + system.traits.radius * 0.022,
				weight: 100 - i,
				distance: 19 + i * 1.55,
				tilt: ((h % 97) / 97 - 0.5) * 0.5,
				node0: ((h % 41) / 41) * TAU,
				phase: i * 2.39996,
			};
		});
		const tints = this.bodiesUniform.map((_, i) => {
			const system = this.companions[i]?.node;
			const tint = starTint(system?.traits.temperature ?? 5800);
			return new Vector3(tint.r, tint.g, tint.b);
		});
		this.screen = new Mesh(
			new PlaneGeometry(2, 2),
			new ShaderMaterial({
				vertexShader: BLACK_HOLE_VERTEX,
				fragmentShader: BLACK_HOLE_FRAGMENT,
				depthTest: false,
				depthWrite: false,
				uniforms: {
					uSky: { value: BLACK_CUBE },
					uNoise: { value: noise },
					uTime: { value: 0 },
					uSkyGain: { value: 1 },
					uStars: { value: 1 },
					uHeat: { value: 6200 },
					uGain: { value: 1 },
					uPixel: { value: 0.001 },
					uSteps: { value: 190 },
					uBodyCount: { value: this.companions.length },
					uBodies: { value: this.bodiesUniform },
					uTints: { value: tints },
				},
			}),
		);
		this.screen.frustumCulled = false;
		this.layers.back.add(this.screen);
	}

	get drawn(): number {
		return this.companions.length + 1;
	}

	sync(node: SceneNode): void {
		void node;
	}

	update(frame: Frame): void {
		const { settings, clocks } = frame;
		if (!this.sky) {
			this.sky = this.textures.sky(77, { band: 1, dust: 1, gas: 0.6 });
			set(this.screen.material, { uSky: this.sky.texture });
		}
		this.companions.forEach((body, i) => {
			// Kepler again, slowed down so that names can be read.
			const angle = body.phase + clocks.orbit * 0.035 * (19 / body.distance) ** 1.5;
			const x = Math.cos(angle) * body.distance;
			const z = Math.sin(angle) * body.distance;
			const y = Math.sin(angle - body.node0) * body.distance * Math.sin(body.tilt);
			body.place.set(x, y, z);
			appear(body.place, frame.camera.position, body.position);
			this.bodiesUniform[i]?.set(x, y, z, body.radius);
		});
		set(this.screen.material, {
			uTime: clocks.star * 1.4,
			uSkyGain: 1.15 * settings.galaxyVisibility,
			uStars: settings.starfield ? settings.starDensity : 0,
			uPixel: (2 * Math.tan((frame.camera.fov * Math.PI) / 360)) / frame.pixelHeight,
			uSteps: settings.disableExpensive ? 80 : STEPS[settings.volumetricQuality],
		});
	}

	bodies(): Iterable<BodyView> {
		return this.companions;
	}

	find(id: string): BodyView | undefined {
		return this.companions.find(({ node }) => node.id === id);
	}

	dispose(): void {
		this.sky?.dispose();
		this.screen.geometry.dispose();
		this.screen.material.dispose();
	}
}
