import { containingScene, type CosmosEngine, type Viewpoint } from '../core/CosmosEngine';
import { isPlace } from '../core/Places';
import type { CosmosSettings } from '../settings/SettingsTypes';
import type { CosmosModel } from '../types';

const LIMIT = 60;

/** Where the user has been and how to get somewhere: history, keyboard and moving between scales. */
export class NavigationController {
	private readonly past: Viewpoint[] = [];
	private readonly future: Viewpoint[] = [];
	private readonly held = new Set<string>();
	model: CosmosModel | null = null;
	/** Actions that belong to the interface rather than the camera. */
	onSearch: () => void = () => undefined;
	onEscape: () => void = () => undefined;
	onHistory: () => void = () => undefined;

	constructor(
		private readonly engine: CosmosEngine,
		private readonly settings: Readonly<CosmosSettings>,
	) {}

	get canGoBack(): boolean {
		return this.settings.navigationHistory && this.past.length > 0;
	}

	get canGoForward(): boolean {
		return this.settings.navigationHistory && this.future.length > 0;
	}

	get canGoUp(): boolean {
		return this.engine.scene?.parent != null;
	}

	goTo(id: string, mode: 'look' | 'enter' = 'look'): void {
		this.remember();
		void this.engine.goTo(id, mode);
	}

	home(): void {
		const { scene } = this.engine;
		if (scene && isPlace(scene)) this.goTo(scene.id, 'enter');
		else this.universe();
	}

	/** Back to the vault's universe as a whole. */
	universe(): void {
		if (this.model) this.goTo(this.model.root.id, 'enter');
	}

	/** Leaves the current scale and looks at it from outside. */
	up(): void {
		const here = this.engine.scene;
		if (!here || this.engine.travelling) return;
		const outside = containingScene(here);
		if (outside) this.goTo(outside.id, 'enter');
	}

	/** Enters whatever the camera is following. */
	down(): void {
		const { focusId } = this.engine;
		if (focusId && !this.engine.travelling) this.goTo(focusId, 'enter');
	}

	back(): void {
		this.step(this.past, this.future);
	}

	forward(): void {
		this.step(this.future, this.past);
	}

	private step(from: Viewpoint[], to: Viewpoint[]): void {
		if (!this.settings.navigationHistory) return;
		let target = from.pop();
		// Skip places that no longer exist.
		while (target && !this.engine.resolve(target.focus ?? target.scene)) target = from.pop();
		const here = this.engine.viewpoint;
		if (target && here) {
			to.push(here);
			if (target.focus) void this.engine.goTo(target.focus, 'look', target.pose);
			else void this.engine.goTo(target.scene, 'enter', target.pose);
		}
		this.onHistory();
	}

	private remember(): void {
		const here = this.engine.viewpoint;
		if (!here || !this.settings.navigationHistory) return;
		this.past.push(here);
		if (this.past.length > LIMIT) this.past.shift();
		this.future.length = 0;
		this.onHistory();
	}

	/** Returns whether the key was used. */
	keyDown(event: KeyboardEvent): boolean {
		if (!this.settings.keyboard || event.ctrlKey || event.metaKey || event.altKey) return false;
		const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
		if (HELD.has(key)) {
			this.held.add(key);
			this.engine.wake();
			return true;
		}
		const actions: Record<string, () => void> = {
			h: () => this.home(),
			'/': () => this.onSearch(),
			' ': () => (this.engine.paused = !this.engine.paused),
			Backspace: () => this.back(),
			Enter: () => this.down(),
			u: () => this.up(),
			Escape: () => this.onEscape(),
		};
		const action = actions[key];
		action?.();
		return action !== undefined;
	}

	keyUp(event: KeyboardEvent): void {
		this.held.delete(event.key.length === 1 ? event.key.toLowerCase() : event.key);
	}

	releaseKeys(): void {
		this.held.clear();
	}

	/** Applies keys that are held down. Call once per frame. */
	update(dt: number): void {
		const { controls, camera } = this.engine;
		if (this.held.size === 0 || !controls || !camera) return;
		const { moveSpeed, zoomSpeed, sensitivity, invertCamera } = this.settings;
		const axis = (plus: string, minus: string): number => (this.held.has(plus) ? 1 : 0) - (this.held.has(minus) ? 1 : 0);
		const turn = dt * 1.1 * sensitivity * (invertCamera ? -1 : 1);
		controls.rotate(axis('ArrowRight', 'ArrowLeft') * -turn, axis('ArrowUp', 'ArrowDown') * turn);
		const move = dt * 0.55 * moveSpeed;
		controls.pan(axis('a', 'd') * move, axis('w', 's') * move, camera);
		const zoom = axis('-', '+') + axis('_', '=');
		if (zoom !== 0) controls.zoom(zoom * dt * 1.6 * zoomSpeed);
	}
}

const HELD = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd', '+', '-', '=', '_']);
