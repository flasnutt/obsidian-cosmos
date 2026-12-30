import {
	Color,
	HalfFloatType,
	LinearFilter,
	LinearSRGBColorSpace,
	NoToneMapping,
	RGBAFormat,
	Vector2,
	Vector3,
	WebGLRenderTarget,
	WebGLRenderer,
	type IUniform,
	type PerspectiveCamera,
	type Scene,
	type ShaderMaterial,
	type Texture,
} from 'three';
import type { CosmosSettings } from '../settings/SettingsTypes';
import { Effects } from './Effects';
import { FullscreenPass, TextureGenerator, quadMaterial, set } from './TextureGenerator';

/** Independent clocks, so switching one kind of motion off freezes it in place instead of resetting it. */
export interface Clocks {
	orbit: number;
	planetSpin: number;
	moonSpin: number;
	starSpin: number;
	star: number;
	galaxy: number;
	nebula: number;
}

/** Everything a scene needs to know to update itself. */
export interface Frame {
	clocks: Clocks;
	/** Seconds of real time since the last frame; for fades and camera easing. */
	dt: number;
	/** Seconds the stellar clock advanced. */
	starDt: number;
	camera: PerspectiveCamera;
	/** Picture height in rendered pixels. */
	pixelHeight: number;
	settings: Readonly<CosmosSettings>;
	marchSteps: number;
	/**
	 * Point everything is drawn relative to. Zero in most scenes; at the true scale of the Solar
	 * System it follows the camera's target, because the GPU cannot resolve a moon billions of
	 * kilometres from zero.
	 */
	origin: Vector3;
	/** Point the camera turns around. */
	focus: Vector3;
	/** Id of the object the camera follows, which gets the finest textures. */
	focusId: string | null;
}

/**
 * A scene is drawn in three layers: a background, volumes rendered at reduced resolution that may
 * absorb it, and solid objects in front with proper depth.
 */
export interface Layers {
	back: Scene;
	volume: Scene;
	main: Scene;
	/** Draw volumes at full resolution, for fine structure in thin discs. */
	sharp?: boolean;
	/** Drawn last, over everything. */
	front?: Scene;
	/** Draw the front layer in several depth ranges, for scenes that span from metres to light hours. */
	deep?: boolean;
}

const DEPTH_RANGES = 4;
const PIXEL_SCALE = { low: 0.6, medium: 0.8, high: 1, ultra: 1 };
const MARCH_STEPS = { low: 22, medium: 40, high: 64 };
/** Resolution of the volume layer relative to the picture. */
const VOLUME_SCALE = { low: 0.4, medium: 0.6, high: 0.75 };

interface Targets {
	scale: number;
	back: WebGLRenderTarget;
	volume: WebGLRenderTarget;
	main: WebGLRenderTarget;
}

/** Owns the WebGL context and turns scenes into pictures. */
export class Renderer {
	readonly gl: WebGLRenderer;
	readonly textures: TextureGenerator;
	private readonly effects: Effects;
	private readonly pass = new FullscreenPass();
	private readonly combine: ShaderMaterial;
	private readonly slots: (Targets | null)[] = [null, null];
	private mixed: WebGLRenderTarget | null = null;
	private width = 1;
	private height = 1;
	private volumeScale = 0.5;
	private size = new Vector2(1, 1);
	/** Lowered by automatic optimization. */
	private adaptive = 1;

	constructor(canvas: HTMLCanvasElement) {
		this.gl = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false });
		this.gl.outputColorSpace = LinearSRGBColorSpace;
		this.gl.toneMapping = NoToneMapping;
		this.gl.autoClear = false;
		this.gl.info.autoReset = false;
		this.gl.setClearColor(new Color(0, 0, 0), 0);
		this.textures = new TextureGenerator(this.gl);
		this.effects = new Effects(this.gl);
		this.combine = quadMaterial(
			/* glsl */ `
varying vec2 vUv; uniform sampler2D uBack; uniform sampler2D uVolume; uniform vec2 uTexel;
void main() {
	// Averaging 4x4 samples removes the dither pattern of the ray marcher.
	vec4 v = vec4(0.0);
	for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) v += texture2D(uVolume, vUv + (vec2(x, y) * 2.0 - 1.0) * uTexel);
	v *= 0.25;
	gl_FragColor = vec4(texture2D(uBack, vUv).rgb * (1.0 - v.a) + v.rgb, 1.0);
}`,
			{ uBack: { value: null }, uVolume: { value: null }, uTexel: { value: new Vector2() } },
		);
	}

	private preparing: Promise<Texture> | null = null;

	/** Compiles everything that is shared by all scenes. Resolves with the 3D noise for volumes. */
	prepare(): Promise<Texture> {
		this.preparing ??= Promise.all([this.textures.prepare(), this.effects.prepare(), this.pass.compile(this.gl, this.combine)]).then(([noise]) => noise);
		return this.preparing;
	}

	get pixelHeight(): number {
		return this.height;
	}

	marchSteps(settings: Readonly<CosmosSettings>): number {
		return Math.round(MARCH_STEPS[settings.volumetricQuality] * (this.adaptive < 0.75 ? 0.75 : 1));
	}

	/** Adjusts the resolution. Cheap when nothing changed, so it may be called every frame. */
	resize(cssWidth: number, cssHeight: number, density: number, settings: Readonly<CosmosSettings>, adaptive: number): void {
		const native = settings.renderQuality === 'ultra' ? Math.min(density, 2) : Math.min(density, 1.25);
		const scale = native * PIXEL_SCALE[settings.renderQuality] * adaptive;
		const width = Math.max(2, Math.round(cssWidth * scale));
		const height = Math.max(2, Math.round(cssHeight * scale));
		this.adaptive = adaptive;
		this.textures.maxSize = Math.min(Number(settings.textureResolution), this.gl.capabilities.maxTextureSize);
		const volumeScale = VOLUME_SCALE[settings.volumetricQuality];
		if (width === this.width && height === this.height && volumeScale === this.volumeScale) return;
		this.volumeScale = volumeScale;
		this.width = width;
		this.height = height;
		this.size = new Vector2(width, height);
		this.gl.setPixelRatio(1);
		this.gl.setSize(width, height, false);
		this.effects.resize(width, height);
		this.releaseSlot(0);
		this.releaseSlot(1);
		this.mixed?.dispose();
		this.mixed = null;
	}

	/** Draws one scene, or two while travelling between scales. */
	render(first: { layers: Layers; camera: PerspectiveCamera }, second: { layers: Layers; camera: PerspectiveCamera } | null, mix: number, settings: Readonly<CosmosSettings>, fade: number): void {
		this.gl.info.reset();
		let picture = this.draw(0, first.layers, first.camera);
		if (second) {
			const other = this.draw(1, second.layers, second.camera);
			this.mixed ??= this.target(1, 0, false);
			this.effects.crossfade(picture.texture, other.texture, mix, this.mixed);
			picture = this.mixed;
		} else if (this.slots[1]) {
			this.releaseSlot(1);
		}
		this.effects.present(picture, {
			bloom: settings.disableExpensive ? 0 : settings.bloom,
			exposure: settings.exposure,
			temperature: settings.colorTemperature,
			fade,
		});
	}

	private draw(slot: 0 | 1, layers: Layers, camera: PerspectiveCamera): WebGLRenderTarget {
		const scale = layers.sharp ? 1 : this.volumeScale;
		const known = this.slots[slot];
		if (known && known.scale !== scale) {
			known.volume.dispose();
			known.volume = this.target(scale, 0, false);
			known.scale = scale;
		}
		const targets = (this.slots[slot] ??= {
			scale,
			back: this.target(1, 0, false),
			volume: this.target(scale, 0, false),
			main: this.target(1, 4, true),
		});
		const { gl } = this;
		gl.setRenderTarget(targets.back);
		gl.clear();
		gl.render(layers.back, camera);
		gl.setRenderTarget(targets.volume);
		gl.clear();
		if (layers.volume.children.length > 0) gl.render(layers.volume, camera);
		gl.setRenderTarget(targets.main);
		gl.clear();
		set(this.combine, { uBack: targets.back.texture, uVolume: targets.volume.texture });
		(this.combine.uniforms.uTexel as IUniform<Vector2>).value.set(1 / targets.volume.width, 1 / targets.volume.height).multiplyScalar(layers.sharp ? 0.5 : 1);
		this.pass.render(gl, this.combine, targets.main);
		if (layers.deep) this.drawDeep(layers.main, camera);
		else gl.render(layers.main, camera);
		if (layers.front) gl.render(layers.front, camera);
		return targets.main;
	}

	/** One depth buffer cannot tell apart what is near and what is a million times further, so each range gets a fresh one. */
	private drawDeep(scene: Scene, camera: PerspectiveCamera): void {
		const { near, far } = camera;
		const step = (far / near) ** (1 / DEPTH_RANGES);
		for (let i = DEPTH_RANGES - 1; i >= 0; i--) {
			camera.near = near * step ** i;
			camera.far = near * step ** (i + 1) * 1.0005;
			camera.updateProjectionMatrix();
			this.gl.clearDepth();
			this.gl.render(scene, camera);
		}
		camera.near = near;
		camera.far = far;
		camera.updateProjectionMatrix();
	}

	private target(scale: number, samples: number, depthBuffer: boolean): WebGLRenderTarget {
		return new WebGLRenderTarget(Math.max(1, Math.round(this.size.x * scale)), Math.max(1, Math.round(this.size.y * scale)), {
			type: HalfFloatType,
			format: RGBAFormat,
			minFilter: LinearFilter,
			magFilter: LinearFilter,
			samples,
			depthBuffer,
		});
	}

	private releaseSlot(slot: 0 | 1): void {
		const targets = this.slots[slot];
		if (!targets) return;
		for (const target of [targets.back, targets.volume, targets.main]) target.dispose();
		this.slots[slot] = null;
	}

	dispose(): void {
		this.releaseSlot(0);
		this.releaseSlot(1);
		this.mixed?.dispose();
		this.effects.dispose();
		this.textures.dispose();
		this.combine.dispose();
		this.pass.dispose();
		this.gl.dispose();
		this.gl.forceContextLoss();
	}
}
