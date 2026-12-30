import { Quaternion, Vector3, type PerspectiveCamera } from 'three';
import { clamp, damping, easeInOut, lerp } from '../utils/MathUtils';

export interface Pose {
	yaw: number;
	pitch: number;
	distance: number;
}

/** Writes the current position of whatever the camera looks at. */
export type Anchor = (out: Vector3) => void;

interface Flight {
	time: number;
	duration: number;
	from: Vector3;
	start: Pose;
	end: Pose;
	/** How far the camera pulls back on the way, in powers of e. */
	arc: number;
	done: (() => void) | null;
}

const ORIGIN: Anchor = (out) => out.set(0, 0, 0);
const MAX_PITCH = Math.PI / 2 - 0.02;

/**
 * Orbits a target that may itself be moving. Input changes a goal and the camera eases
 * towards it; longer journeys are flights along a gentle arc.
 */
export class CameraController {
	private anchor: Anchor = ORIGIN;
	private readonly offset = new Vector3();
	private readonly target = new Vector3();
	private readonly now: Pose = { yaw: 0.6, pitch: 0.35, distance: 100 };
	private readonly goal: Pose = { yaw: 0.6, pitch: 0.35, distance: 100 };
	private flight: Flight | null = null;
	minDistance = 0.01;
	maxDistance = 1000;
	/** Radius of the scene; panning may not leave it while limits are on. */
	reach = 1000;
	limited = true;

	get flying(): boolean {
		return this.flight !== null;
	}

	/** How fast a flight covers ground compared with what is in view, 0 to 1. */
	get rush(): number {
		const { flight } = this;
		if (!flight) return 0;
		const change = Math.abs(Math.log(flight.end.distance / flight.start.distance)) * 0.12 + flight.arc * 0.22;
		return Math.min(1, change) * Math.sin(Math.PI * easeInOut(flight.time / flight.duration)) ** 2;
	}

	get pose(): Pose {
		return { ...this.goal };
	}

	get distance(): number {
		return this.now.distance;
	}

	get focusPoint(): Vector3 {
		return this.target;
	}

	/** Places the camera at once. */
	jump(anchor: Anchor | null, pose: Partial<Pose>): void {
		this.anchor = anchor ?? ORIGIN;
		this.offset.set(0, 0, 0);
		this.flight = null;
		Object.assign(this.goal, pose);
		Object.assign(this.now, this.goal);
		this.anchor(this.target);
	}

	fly(anchor: Anchor | null, pose: Partial<Pose>, duration: number, done: (() => void) | null = null): void {
		const end = { ...this.now, ...pose };
		// Turn the short way round.
		end.yaw = this.now.yaw + Math.atan2(Math.sin(end.yaw - this.now.yaw), Math.cos(end.yaw - this.now.yaw));
		if (duration <= 0) {
			this.jump(anchor, end);
			done?.();
			return;
		}
		this.anchor = anchor ?? ORIGIN;
		const destination = new Vector3();
		this.anchor(destination);
		const travel = destination.distanceTo(this.target);
		this.flight = {
			time: 0,
			duration,
			from: this.target.clone(),
			start: { ...this.now },
			end,
			arc: Math.max(0, Math.log(travel / Math.max(this.now.distance, end.distance)) * 0.75),
			done,
		};
		this.offset.set(0, 0, 0);
	}

	rotate(dx: number, dy: number): void {
		if (this.flight) return;
		this.goal.yaw -= dx;
		this.goal.pitch += dy;
		if (this.limited) this.goal.pitch = clamp(this.goal.pitch, -MAX_PITCH, MAX_PITCH);
	}

	/** Positive amounts move away from the target. */
	zoom(amount: number): void {
		if (this.flight) return;
		this.goal.distance = clamp(this.goal.distance * Math.exp(amount), this.minDistance, this.maxDistance * 1.25);
	}

	/** Moves sideways; `x` and `y` are fractions of the picture height. */
	pan(x: number, y: number, camera: PerspectiveCamera): void {
		if (this.flight) return;
		const scale = 2 * Math.tan((camera.fov * Math.PI) / 360) * this.now.distance;
		const move = new Vector3(-x * scale, y * scale, 0).applyQuaternion(camera.quaternion);
		this.offset.add(move);
		if (this.limited) {
			const point = this.anchorPoint().add(this.offset);
			if (point.length() > this.reach) {
				point.setLength(this.reach);
				this.offset.copy(point).sub(this.anchorPoint());
			}
		}
	}

	private anchorPoint(): Vector3 {
		const point = new Vector3();
		this.anchor(point);
		return point;
	}

	update(dt: number, camera: PerspectiveCamera): void {
		const destination = this.anchorPoint();
		const { flight } = this;
		if (flight) {
			flight.time = Math.min(flight.duration, flight.time + dt);
			const t = flight.time / flight.duration;
			const e = easeInOut(t);
			this.target.lerpVectors(flight.from, destination, e);
			this.now.yaw = lerp(flight.start.yaw, flight.end.yaw, e);
			this.now.pitch = lerp(flight.start.pitch, flight.end.pitch, e);
			this.now.distance = Math.exp(lerp(Math.log(flight.start.distance), Math.log(flight.end.distance), e) + flight.arc * Math.sin(Math.PI * e));
			Object.assign(this.goal, this.now);
			if (t >= 1) {
				this.flight = null;
				flight.done?.();
			}
		} else {
			const ease = damping(9, dt);
			this.target.copy(destination).add(this.offset);
			this.now.yaw += (this.goal.yaw - this.now.yaw) * ease;
			this.now.pitch += (this.goal.pitch - this.now.pitch) * ease;
			this.now.distance = Math.exp(lerp(Math.log(this.now.distance), Math.log(this.goal.distance), ease));
		}
		this.apply(camera);
	}

	/** Moves only the camera object; used when its scene is not the active one. */
	apply(camera: PerspectiveCamera): void {
		const { yaw, pitch, distance } = this.now;
		const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -pitch));
		camera.quaternion.copy(turn);
		camera.position.set(0, 0, distance).applyQuaternion(turn).add(this.target);
		camera.near = distance * 0.002;
		camera.far = Math.max(this.reach * 30, distance * 30);
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld();
	}
}
