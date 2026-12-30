import { AdditiveBlending, BufferAttribute, BufferGeometry, Mesh, PlaneGeometry, Points, ShaderMaterial, type Scene, type WebGLCubeRenderTarget } from 'three';
import type { CosmosSettings } from '../settings/SettingsTypes';
import { BRIGHT_STARS } from '../data/brightStars';
import { equatorialDirection } from '../data/solarSystem';
import { Random, blackbody } from '../utils/MathUtils';
import { set } from './TextureGenerator';
import type { Frame } from './Renderer';
import { BLACK_CUBE, type TextureGenerator } from './TextureGenerator';

export interface BackdropLook {
	seed: number;
	/** Strength of the galactic band; 0 between galaxies. */
	band: number;
	stars: number;
	/** Faint smudges of distant galaxies. */
	galaxies: number;
	/** The sky as seen from Earth: real constellations and the Milky Way in its true place. */
	real?: boolean;
}

const MAX_STARS = 44000;

/** Everything infinitely far away: resolved stars, distant galaxies and the glow of the home galaxy. */
export class Backdrop {
	private readonly sky: Mesh<PlaneGeometry, ShaderMaterial>;
	private readonly stars: Points<BufferGeometry, ShaderMaterial>;
	private cube: WebGLCubeRenderTarget | null = null;
	private painted = '';

	constructor(
		scene: Scene,
		private readonly look: BackdropLook,
		private readonly textures: TextureGenerator,
	) {
		this.sky = new Mesh(
			new PlaneGeometry(2, 2),
			new ShaderMaterial({
				depthTest: false,
				depthWrite: false,
				uniforms: { uSky: { value: BLACK_CUBE }, uGain: { value: 1 } },
				vertexShader: /* glsl */ `varying vec3 vDir; void main() { vec4 v = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0); vDir = transpose(mat3(viewMatrix)) * (v.xyz / v.w); gl_Position = vec4(position.xy, 0.0, 1.0); }`,
				fragmentShader: /* glsl */ `varying vec3 vDir; uniform samplerCube uSky; uniform float uGain; void main() { gl_FragColor = vec4(textureCube(uSky, vec3(-vDir.x, vDir.yz)).rgb * uGain, 1.0); }`,
			}),
		);
		this.sky.frustumCulled = false;
		this.sky.renderOrder = -10;
		this.sky.visible = look.band > 0;

		const rng = new Random(look.seed + 5);
		const place = new Float32Array(MAX_STARS * 3);
		const color = new Float32Array(MAX_STARS * 4);
		const axis = [rng.range(-0.4, 0.4), 1, rng.range(-0.4, 0.4)] as const;
		for (let i = 0; i < MAX_STARS; i++) {
			let d = rng.direction();
			// Stars gather towards the galactic plane.
			for (let k = 0; k < 2 && look.band > 0 && Math.abs(d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2]) > 0.35 + rng.next() * 0.65; k++) d = rng.direction();
			place.set(d, i * 3);
			const isGalaxy = rng.next() < look.galaxies;
			// Few bright stars and very many faint ones, as in the real sky
			const light = isGalaxy ? 0.05 + 0.12 * rng.next() ** 3 : Math.min(0.034 * (1 - rng.next()) ** -0.72, 3.5);
			const [r, g, b] = blackbody(isGalaxy ? rng.range(4200, 8000) : rng.weighted([[3600, 3], [4800, 4], [6200, 4], [8500, 3], [14000, 1]] as const) * rng.range(0.85, 1.15));
			color.set([r, g, b].map((v) => (0.35 + 0.65 * v) * light), i * 4);
			color[i * 4 + 3] = isGalaxy ? rng.range(1.6, 4.5) : 0;
			const real = look.real ? BRIGHT_STARS[i] : undefined;
			if (real) {
				const [ra, dec, magnitude, index] = real;
				place.set(equatorialDirection(ra * 15, dec), i * 3);
				// Ballesteros' formula turns the colour index into a temperature.
				const kelvin = 4600 * (1 / (0.92 * index + 1.7) + 1 / (0.92 * index + 0.62));
				const own = 2.3 * 10 ** (-0.4 * magnitude * 0.85);
				color.set([...blackbody(kelvin).map((v) => (0.25 + 0.75 * v) * own), 0], i * 4);
			} else if (look.real && !isGalaxy) for (let k = 0; k < 3; k++) color[i * 4 + k] = Math.min(color[i * 4 + k] as number, 0.16);
		}
		const geometry = new BufferGeometry();
		geometry.setAttribute('position', new BufferAttribute(place, 3));
		geometry.setAttribute('aColor', new BufferAttribute(color, 4));
		this.stars = new Points(
			geometry,
			new ShaderMaterial({
				blending: AdditiveBlending,
				depthTest: false,
				depthWrite: false,
				transparent: true,
				uniforms: { uScale: { value: 1 } },
				vertexShader: /* glsl */ `attribute vec4 aColor; varying vec3 vColor; varying float vSoft; uniform float uScale;
void main() {
	vec4 v = vec4(mat3(viewMatrix) * position, 1.0);
	gl_Position = projectionMatrix * vec4(v.xyz * 100.0, 1.0);
	float peak = max(aColor.r, max(aColor.g, aColor.b));
	float size = aColor.a > 0.0 ? aColor.a * 2.2 : 2.4 + 3.2 * sqrt(peak);
	gl_PointSize = size * uScale; vSoft = aColor.a; vColor = aColor.rgb * (aColor.a > 0.0 ? 1.0 : 1.5);
}`,
				fragmentShader: /* glsl */ `varying vec3 vColor; varying float vSoft;
void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float r2 = dot(p, p); if (r2 > 1.0) discard; gl_FragColor = vec4(vColor * (vSoft > 0.0 ? exp(-r2 * 3.5) : exp(-r2 * 9.0) * 1.6 + 0.05 * exp(-r2 * 2.5)) * (1.0 - r2), 1.0); }`,
			}),
		);
		this.stars.frustumCulled = false;
		scene.add(this.sky, this.stars);
	}

	update(frame: Frame): void {
		const { settings } = frame;
		this.stars.visible = settings.starfield;
		this.stars.geometry.setDrawRange(0, Math.round(MAX_STARS * 0.5 * this.look.stars * settings.starDensity));
		set(this.stars.material, { uScale: Math.max(0.8, frame.pixelHeight / 1000) });
		this.paint(settings);
		set(this.sky.material, { uGain: 1 });
	}

	private paint(settings: Readonly<CosmosSettings>): void {
		if (this.look.band <= 0) return;
		const wanted = [settings.galaxyVisibility, settings.darkDust, settings.nebulaVisibility, this.textures.maxSize].join();
		if (wanted === this.painted) return;
		this.painted = wanted;
		const previous = this.cube;
		this.cube = this.textures.sky(this.look.seed, { band: this.look.band * settings.galaxyVisibility, dust: settings.darkDust, gas: settings.nebulaVisibility, real: this.look.real });
		previous?.dispose();
		set(this.sky.material, { uSky: this.cube.texture });
	}

	dispose(): void {
		this.cube?.dispose();
		this.sky.geometry.dispose();
		this.sky.material.dispose();
		this.stars.geometry.dispose();
		this.stars.material.dispose();
	}
}
