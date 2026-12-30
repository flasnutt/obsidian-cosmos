import { HalfFloatType, LinearFilter, RGBAFormat, Vector2, Vector3, WebGLRenderTarget, type IUniform, type ShaderMaterial, type Texture, type WebGLRenderer } from 'three';
import { blackbody } from '../utils/MathUtils';
import { FullscreenPass, quadMaterial, set } from './TextureGenerator';

const LEVELS = 6;

/** Lens glow and the final conversion from scene light to screen colours. */
export class Effects {
	private readonly pass = new FullscreenPass();
	private levels: WebGLRenderTarget[] = [];
	private readonly down: ShaderMaterial;
	private readonly up: ShaderMaterial;
	private readonly finish: ShaderMaterial;
	private readonly blend: ShaderMaterial;

	constructor(private readonly renderer: WebGLRenderer) {
		const source = (): Record<string, IUniform> => ({ uMap: { value: null }, uTexel: { value: new Vector2() }, uFirst: { value: 0 } });
		this.down = quadMaterial(
			/* glsl */ `
varying vec2 vUv; uniform sampler2D uMap; uniform vec2 uTexel; uniform float uFirst;
vec3 tap(vec2 o) {
	// max() also turns an invalid pixel into black before the glow can spread it.
	vec3 c = max(texture2D(uMap, vUv + o * uTexel).rgb, vec3(0.0));
	// On the first level single bright pixels are tamed, otherwise tiny stars flicker.
	return uFirst > 0.5 ? c / (1.0 + max(c.r, max(c.g, c.b)) * 0.25) : c;
}
void main() {
	vec3 c = tap(vec2(0.0)) * 0.125;
	c += (tap(vec2(-2, -2)) + tap(vec2(2, -2)) + tap(vec2(-2, 2)) + tap(vec2(2, 2))) * 0.03125;
	c += (tap(vec2(0, -2)) + tap(vec2(0, 2)) + tap(vec2(-2, 0)) + tap(vec2(2, 0))) * 0.0625;
	c += (tap(vec2(-1, -1)) + tap(vec2(1, -1)) + tap(vec2(-1, 1)) + tap(vec2(1, 1))) * 0.125;
	gl_FragColor = vec4(min(c, vec3(60.0)), 1.0);
}`,
			source(),
		);
		this.up = quadMaterial(
			/* glsl */ `
varying vec2 vUv; uniform sampler2D uMap; uniform sampler2D uBase; uniform vec2 uTexel; uniform float uFirst;
void main() {
	vec3 c = texture2D(uMap, vUv).rgb * 4.0;
	c += (texture2D(uMap, vUv + uTexel * vec2(-1, 0)).rgb + texture2D(uMap, vUv + uTexel * vec2(1, 0)).rgb + texture2D(uMap, vUv + uTexel * vec2(0, -1)).rgb + texture2D(uMap, vUv + uTexel * vec2(0, 1)).rgb) * 2.0;
	c += texture2D(uMap, vUv + uTexel * vec2(-1, -1)).rgb + texture2D(uMap, vUv + uTexel * vec2(1, -1)).rgb + texture2D(uMap, vUv + uTexel * vec2(-1, 1)).rgb + texture2D(uMap, vUv + uTexel * vec2(1, 1)).rgb;
	gl_FragColor = vec4(mix(texture2D(uBase, vUv).rgb, c / 16.0, 0.62), 1.0);
}`,
			{ ...source(), uBase: { value: null } },
		);
		this.finish = quadMaterial(
			/* glsl */ `
varying vec2 vUv; uniform sampler2D uMap; uniform sampler2D uBloom; uniform float uBloomAmount, uExposure, uFade; uniform vec3 uBalance;
vec3 filmic(vec3 v) {
	const mat3 A = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
	const mat3 B = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
	v = A * v;
	v = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081);
	return clamp(B * v, 0.0, 1.0);
}
void main() {
	vec3 c = texture2D(uMap, vUv).rgb;
	if (uBloomAmount > 0.0) c = mix(c, texture2D(uBloom, vUv).rgb, uBloomAmount);
	// Lenses lose a little light towards the corners.
	vec2 corner = vUv - 0.5;
	c *= 1.0 - 0.42 * smoothstep(0.18, 0.62, dot(corner, corner));
	c = filmic(c * uBalance * uExposure * 1.6) * uFade;
	c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
	// Fine noise hides the steps between neighbouring dark shades.
	float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
	gl_FragColor = vec4(c + (n - 0.5) / 255.0, 1.0);
}`,
			{ uMap: { value: null }, uBloom: { value: null }, uBloomAmount: { value: 0 }, uExposure: { value: 1 }, uFade: { value: 1 }, uBalance: { value: new Vector3(1, 1, 1) } },
		);
		this.blend = quadMaterial(
			`varying vec2 vUv; uniform sampler2D uA; uniform sampler2D uB; uniform float uMix;
void main() { gl_FragColor = vec4(mix(texture2D(uA, vUv).rgb, texture2D(uB, vUv).rgb, uMix), 1.0); }`,
			{ uA: { value: null }, uB: { value: null }, uMix: { value: 0 } },
		);
	}

	async prepare(): Promise<void> {
		await Promise.all([this.down, this.up, this.finish, this.blend].map((material) => this.pass.compile(this.renderer, material)));
	}

	resize(width: number, height: number): void {
		this.releaseLevels();
		for (let i = 0; i < LEVELS; i++) {
			width = Math.max(2, width >> 1);
			height = Math.max(2, height >> 1);
			// Two targets per level: the downsampled picture and the accumulated glow.
			for (let j = 0; j < 2; j++)
				this.levels.push(new WebGLRenderTarget(width, height, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false }));
		}
	}

	/** Fades between two finished scenes while the camera travels from one scale to another. */
	crossfade(a: Texture, b: Texture, amount: number, target: WebGLRenderTarget): void {
		set(this.blend, { uA: a, uB: b, uMix: amount });
		this.pass.render(this.renderer, this.blend, target);
	}

	present(picture: WebGLRenderTarget, look: { bloom: number; exposure: number; temperature: number; fade: number }): void {
		if (look.bloom > 0) this.glow(picture);
		const [r, g, b] = blackbody(look.temperature);
		const [r0, g0, b0] = blackbody(6500);
		const balance = (this.finish.uniforms.uBalance as IUniform<Vector3>).value.set((r0 / r) ** -0.6, (g0 / g) ** -0.6, (b0 / b) ** -0.6);
		balance.divideScalar(balance.dot(new Vector3(0.2126, 0.7152, 0.0722)));
		set(this.finish, { uMap: picture.texture, uBloom: this.levels[1]?.texture, uBloomAmount: look.bloom * 0.22, uExposure: look.exposure, uFade: look.fade });
		this.pass.render(this.renderer, this.finish, null);
	}

	private glow(picture: WebGLRenderTarget): void {
		let from = picture;
		for (let i = 0; i < LEVELS; i++) {
			const to = this.levels[i * 2] as WebGLRenderTarget;
			set(this.down, { uMap: from.texture, uFirst: i === 0 ? 1 : 0 });
			(this.down.uniforms.uTexel as IUniform<Vector2>).value.set(1 / from.width, 1 / from.height);
			this.pass.render(this.renderer, this.down, to);
			from = to;
		}
		for (let i = LEVELS - 2; i >= 0; i--) {
			set(this.up, { uMap: from.texture, uBase: this.levels[i * 2]?.texture });
			(this.up.uniforms.uTexel as IUniform<Vector2>).value.set(1 / from.width, 1 / from.height);
			from = this.levels[i * 2 + 1] as WebGLRenderTarget;
			this.pass.render(this.renderer, this.up, from);
		}
	}

	private releaseLevels(): void {
		for (const level of this.levels) level.dispose();
		this.levels = [];
	}

	dispose(): void {
		this.releaseLevels();
		for (const material of [this.down, this.up, this.finish, this.blend]) material.dispose();
		this.pass.dispose();
	}
}
