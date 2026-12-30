import { AdditiveBlending, Color, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';
import { clamp, damping } from '../utils/MathUtils';
import { set } from './TextureGenerator';
import type { Frame } from './Renderer';

/** Part of the disc of a star at the origin that no body covers, seen from a point. */
export function uncovered(eye: Vector3, radius: number, bodies: readonly { position: Vector3; radius: number }[]): number {
	const toStar = eye.clone().negate();
	const distance = toStar.length();
	const star = Math.asin(Math.min(1, radius / distance));
	const toBody = new Vector3();
	let light = 1;
	for (const body of bodies) {
		toBody.copy(body.position).sub(eye);
		const d = toBody.length();
		if (d >= distance || d <= body.radius) continue;
		const size = Math.asin(Math.min(1, body.radius / d));
		const gap = toBody.angleTo(toStar);
		light *= 1 - Math.min(1, (size / star) ** 2) * (1 - clamp((gap - Math.abs(size - star)) / Math.max(1e-9, 2 * Math.min(size, star)), 0, 1));
	}
	return light;
}

/**
 * Light of a star scattered inside the lens or the eye. It has a fixed size in the picture, so a
 * star keeps shining when it is too far away to show a disc, and dims when something covers it.
 */
export class Glare {
	readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
	private visibility = 1;

	constructor(tint: Color) {
		this.mesh = new Mesh(
			new PlaneGeometry(2, 2),
			new ShaderMaterial({
				blending: AdditiveBlending,
				depthTest: false,
				depthWrite: false,
				transparent: true,
				uniforms: { uAt: { value: new Vector3() }, uAspect: { value: 1 }, uSize: { value: 0.3 }, uLight: { value: 1 }, uDisc: { value: 0 }, uTint: { value: new Vector3(tint.r, tint.g, tint.b) } },
				vertexShader: /* glsl */ `varying vec2 vAt; uniform vec3 uAt; uniform float uAspect, uSize;
void main() {
	vec4 c = projectionMatrix * viewMatrix * vec4(uAt, 1.0);
	vAt = position.xy;
	gl_Position = c.w <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(c.xy / c.w + position.xy * uSize * vec2(1.0 / uAspect, 1.0), 0.0, 1.0);
}`,
				fragmentShader: /* glsl */ `varying vec2 vAt; uniform float uLight, uDisc; uniform vec3 uTint;
void main() {
	float r = length(vAt); if (r > 1.0) discard;
	float edge = smoothstep(1.0, 0.35, r), a = atan(vAt.y, vAt.x);
	float outside = max(r - uDisc, 0.0);
	float core = exp(-outside * outside * 5200.0) * 9.0 * step(uDisc, 0.02), halo = 0.0016 / (0.0012 + outside * outside) * 0.11 + 0.030 * exp(-outside * 5.0);
	// Fine, irregular rays as eyelashes and lens edges make them
	float rays = pow(0.5 + 0.5 * sin(a * 7.0 + 1.3), 14.0) * 0.5 + pow(0.5 + 0.5 * sin(a * 11.0 + 0.4), 22.0) * 0.4;
	halo += rays * 0.020 * exp(-outside * 9.0);
	gl_FragColor = vec4(mix(uTint, vec3(1.0), 0.55) * (core + halo * edge) * uLight, 1.0);
}`,
			}),
		);
		this.mesh.frustumCulled = false;
	}

	/** `shown` is the star's position for drawing, `disc` its apparent radius in pixels, `visible` the uncovered part. */
	update(frame: Frame, shown: Vector3, disc: number, visible: number, light = 1): void {
		this.visibility += (visible - this.visibility) * damping(12, frame.dt);
		const size = 0.75;
		(this.mesh.material.uniforms.uAt?.value as Vector3).copy(shown);
		set(this.mesh.material, {
			uAspect: frame.camera.aspect,
			uSize: size,
			uDisc: (disc / (frame.pixelHeight / 2)) / size,
			// A large disc already fills the eye; its glare would only wash out the picture.
			uLight: (this.visibility * light) / (1 + (disc / 40) ** 1.5),
		});
		this.mesh.visible = this.visibility > 0.002;
	}

	dispose(): void {
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
	}
}
