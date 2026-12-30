import { Vector3 } from 'three';
import type { CosmosEngine } from '../core/CosmosEngine';
import type { BodyView } from '../rendering/scenes/CosmosScene';
import type { CosmosSettings } from '../settings/SettingsTypes';
import type { CosmosNode } from '../types';

export interface InteractionEvents {
	click: (node: CosmosNode | null) => void;
	doubleClick: (node: CosmosNode | null) => void;
	hover: (node: CosmosNode | null, x: number, y: number) => void;
}

/** Smallest distance in pixels at which a tiny object can still be hit. */
const REACH = 11;
const DOUBLE_CLICK = 260;

export interface Projected {
	x: number;
	y: number;
	/** Distance in front of the camera; negative behind it. */
	depth: number;
	radius: number;
}

const point = new Vector3();

/** Where a body appears, in CSS pixels. */
export function project(engine: CosmosEngine, body: Pick<BodyView, 'position' | 'radius'>, out: Projected): boolean {
	const { camera } = engine;
	if (!camera) return false;
	const { width, height } = engine.size;
	point.copy(body.position).applyMatrix4(camera.matrixWorldInverse);
	out.depth = -point.z;
	if (out.depth <= camera.near) return false;
	const scale = height / 2 / Math.tan((camera.fov * Math.PI) / 360) / out.depth;
	out.x = width / 2 + point.x * scale - engine.offset.x;
	out.y = height / 2 - point.y * scale - engine.offset.y;
	out.radius = body.radius * scale;
	return true;
}

/** Turns mouse, pen and touch input into camera movement and selections. */
export class ObjectInteraction {
	private readonly pointers = new Map<number, { x: number; y: number }>();
	private moved = 0;
	private pinch = 0;
	private pendingClick = 0;
	private button = 0;
	private readonly abort = new AbortController();

	constructor(
		private readonly engine: CosmosEngine,
		private readonly settings: Readonly<CosmosSettings>,
		private readonly events: InteractionEvents,
	) {
		const { canvas } = engine;
		const options = { signal: this.abort.signal };
		canvas.addEventListener('pointerdown', this.down, options);
		canvas.addEventListener('pointermove', this.move, options);
		canvas.addEventListener('pointerup', this.up, options);
		canvas.addEventListener('pointercancel', this.cancel, options);
		canvas.addEventListener('pointerleave', () => events.hover(null, 0, 0), options);
		canvas.addEventListener('wheel', this.wheel, { ...options, passive: false });
		canvas.addEventListener('contextmenu', (event) => event.preventDefault(), options);
	}

	dispose(): void {
		this.abort.abort();
		this.window.clearTimeout(this.pendingClick);
	}

	private get window(): Window {
		return this.engine.canvas.ownerDocument.defaultView ?? activeWindow;
	}

	/** The object at a position in the canvas. What covers the pointer wins over what is merely close to it. */
	pick(x: number, y: number): CosmosNode | null {
		const at: Projected = { x: 0, y: 0, depth: 0, radius: 0 };
		let covering: CosmosNode | null = null;
		let coverDepth = Infinity;
		const near: { node: CosmosNode; gap: number; depth: number }[] = [];
		for (const body of this.engine.bodies()) {
			if (!project(this.engine, body, at)) continue;
			const gap = Math.hypot(at.x - x, at.y - y);
			if (gap <= at.radius && at.depth < coverDepth) {
				covering = body.node;
				coverDepth = at.depth;
			} else if (gap <= at.radius + REACH) near.push({ node: body.node, gap: gap - at.radius, depth: at.depth });
		}
		if (covering && coverDepth < Infinity) {
			const front = near.filter((item) => item.depth < coverDepth && item.gap < 5).sort((a, b) => a.gap - b.gap)[0];
			return front?.node ?? covering;
		}
		return near.sort((a, b) => a.gap - b.gap)[0]?.node ?? null;
	}

	private readonly down = (event: PointerEvent): void => {
		this.engine.canvas.setPointerCapture(event.pointerId);
		this.pointers.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
		this.moved = 0;
		this.pinch = 0;
		this.button = event.button;
		this.events.hover(null, 0, 0);
	};

	private readonly move = (event: PointerEvent): void => {
		const before = this.pointers.get(event.pointerId);
		if (!before) {
			if (event.pointerType === 'mouse') this.events.hover(this.pick(event.offsetX, event.offsetY), event.offsetX, event.offsetY);
			return;
		}
		const dx = event.offsetX - before.x;
		const dy = event.offsetY - before.y;
		before.x = event.offsetX;
		before.y = event.offsetY;
		this.moved += Math.abs(dx) + Math.abs(dy);
		const { controls, camera, size } = this.engine;
		if (this.moved < 4 || !controls || !camera) return;
		const direction = this.settings.invertCamera ? -1 : 1;
		if (this.pointers.size === 2) {
			const [a, b] = [...this.pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
			const gap = Math.hypot(a.x - b.x, a.y - b.y);
			if (this.pinch > 0) controls.zoom(Math.log(this.pinch / Math.max(gap, 1)));
			this.pinch = gap;
			return;
		}
		if (this.button !== 0 || event.shiftKey) {
			const move = (this.settings.moveSpeed * direction) / size.height;
			controls.pan(dx * move, dy * move, camera);
		} else {
			const turn = (this.settings.sensitivity * direction * 2.6) / size.height;
			controls.rotate(dx * turn, dy * turn);
		}
	};

	private readonly up = (event: PointerEvent): void => {
		const known = this.pointers.delete(event.pointerId);
		if (!known || this.moved >= 4 || event.button !== 0) return;
		const node = this.pick(event.offsetX, event.offsetY);
		if (this.pendingClick !== 0) {
			this.window.clearTimeout(this.pendingClick);
			this.pendingClick = 0;
			this.events.doubleClick(node);
			return;
		}
		// A click waits briefly, because the first half of a double-click must not open a note.
		this.pendingClick = this.window.setTimeout(() => {
			this.pendingClick = 0;
			this.events.click(node);
		}, DOUBLE_CLICK);
	};

	private readonly cancel = (event: PointerEvent): void => {
		this.pointers.delete(event.pointerId);
	};

	private readonly wheel = (event: WheelEvent): void => {
		event.preventDefault();
		const lines = event.deltaMode === 1 ? 30 : event.deltaMode === 2 ? 300 : 1;
		const amount = Math.max(-240, Math.min(240, event.deltaY * lines));
		this.engine.controls?.zoom(amount * 0.0016 * this.settings.zoomSpeed);
		this.engine.wake();
	};
}
