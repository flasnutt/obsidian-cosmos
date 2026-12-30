import { PerspectiveCamera, Vector3 } from 'three';
import { sceneEdges, type LinkGraph } from './LinkGraph';
import { SOL, isPlace, placeNode, type PlaceId } from './Places';
import { CameraController, type Anchor, type Pose } from '../rendering/CameraController';
import { GALAXIES } from '../data/galaxies';
import { ConnectionField } from '../rendering/ConnectionRenderer';
import { starTint } from '../rendering/StarRenderer';
import { Renderer, type Clocks, type Frame } from '../rendering/Renderer';
import { MAX_COMPANIONS } from '../rendering/shaders/blackHole';
import type { BodyView, CosmosScene } from '../rendering/scenes/CosmosScene';
import { BlackHoleScene } from '../rendering/scenes/BlackHoleScene';
import { GalaxyScene } from '../rendering/scenes/GalaxyScene';
import { MultiverseScene } from '../rendering/scenes/MultiverseScene';
import { SolarSystemScene } from '../rendering/scenes/SolarSystemScene';
import { SystemScene } from '../rendering/scenes/SystemScene';
import { UniverseScene } from '../rendering/scenes/UniverseScene';
import type { CosmosSettings, SettingKey } from '../settings/SettingsTypes';
import { isSceneNode, type CosmosModel, type CosmosNode, type SceneNode, type SystemNode } from '../types';
import { clamp, damping } from '../utils/MathUtils';
import { PerformanceMonitor } from '../utils/PerformanceMonitor';

export interface EngineEvents {
	/** After every drawn frame. */
	frame?: (dt: number) => void;
	/** The camera is now inside another object. */
	sceneChanged?: (node: SceneNode) => void;
	/** The user zoomed into an object that can be entered, or out of the current one. */
	zoomedThrough?: (direction: 'in' | 'out') => void;
	log?: (...details: unknown[]) => void;
}

export interface Viewpoint {
	scene: string;
	focus: string | null;
	pose: Pose;
}

export interface EngineStats {
	fps: number;
	calls: number;
	triangles: number;
	textures: number;
	geometries: number;
	drawn: number;
	resolution: string;
	pending: number;
}

/** A scene together with the camera looking at it. */
interface Station {
	scene: CosmosScene;
	/** Where the camera is in the scene; used for picking and labels. */
	camera: PerspectiveCamera;
	/** The same camera relative to the origin things are drawn from. */
	eye: PerspectiveCamera;
	origin: Vector3;
	controls: CameraController;
	focus: string | null;
	strings: ConnectionField;
	/** The strings no longer match the model and are tied again before the next frame. */
	stringsStale: boolean;
}

const FIELD_OF_VIEW = 46;
const NOTHING: ReadonlySet<string> = new Set();
const HOME_ANGLES: Record<CosmosSettings['cameraPosition'], { yaw: number; pitch: number }> = {
	cinematic: { yaw: 0.7, pitch: 0.3 },
	above: { yaw: 0.4, pitch: 1.25 },
	edge: { yaw: 0.9, pitch: 0.05 },
};
/** Settings that change how a scene is built, not just how it is drawn. */
const REBUILD_KEYS: SettingKey[] = ['textureResolution', 'planetTextureQuality', 'solarScale'];

/**
 * Runs the universe: owns the frame loop, the clocks and the scene the camera is in, and
 * carries the camera from one scale to the next. Knows nothing about Obsidian.
 */
export class CosmosEngine {
	readonly canvas: HTMLCanvasElement;
	private readonly renderer: Renderer;
	private readonly monitor = new PerformanceMonitor();
	private readonly clocks: Clocks = { orbit: 0, planetSpin: 0, moonSpin: 0, starSpin: 0, star: 0, galaxy: 0, nebula: 0 };
	private readonly motionQuery: MediaQueryList;
	private model: CosmosModel | null = null;
	private station: Station | null = null;
	/** The scene being left, still visible while the next one fades in. */
	private leaving: { station: Station; time: number; duration: number } | null = null;
	private links: LinkGraph | null = null;
	private highlighted: string | null = null;
	private journey = 0;
	private loop = 0;
	private last = 0;
	private fade = 0;
	private visible = true;
	private active = true;
	private userPaused = false;
	private stillSince = 0;
	private lastDrawn = 0;
	private lastPose = '';
	private width = 1;
	private height = 1;
	private rebuildQueued = false;

	constructor(
		private readonly host: HTMLElement,
		private readonly settings: Readonly<CosmosSettings>,
		private readonly events: EngineEvents,
	) {
		this.canvas = host.createEl('canvas', { cls: 'cosmos-canvas', prepend: true });
		this.renderer = new Renderer(this.canvas);
		this.motionQuery = this.window.matchMedia('(prefers-reduced-motion: reduce)');
		this.start();
	}

	private get window(): Window {
		return this.host.ownerDocument.defaultView ?? activeWindow;
	}

	// --- State ---------------------------------------------------------------------

	get scene(): SceneNode | null {
		return this.station?.scene.node ?? null;
	}

	get focusId(): string | null {
		return this.station?.focus ?? null;
	}

	get camera(): PerspectiveCamera | null {
		return this.station?.camera ?? null;
	}

	get controls(): CameraController | null {
		return this.station?.controls ?? null;
	}

	get travelling(): boolean {
		return this.journey > 0;
	}

	get paused(): boolean {
		return this.userPaused;
	}

	set paused(value: boolean) {
		this.userPaused = value;
		this.wake();
	}

	get size(): { width: number; height: number } {
		return { width: this.width, height: this.height };
	}

	get reducedMotion(): boolean {
		const { reducedMotion } = this.settings;
		return reducedMotion === 'on' || (reducedMotion === 'system' && this.motionQuery.matches);
	}

	get viewpoint(): Viewpoint | null {
		const { station } = this;
		return station && { scene: station.scene.node.id, focus: station.focus, pose: station.controls.pose };
	}

	get stats(): EngineStats {
		const { info } = this.renderer.gl;
		return {
			fps: this.monitor.fps,
			calls: info.render.calls,
			triangles: info.render.triangles,
			textures: info.memory.textures,
			geometries: info.memory.geometries,
			drawn: this.station?.scene.drawn ?? 0,
			resolution: `${this.canvas.width} x ${this.canvas.height}`,
			pending: this.renderer.textures.pending,
		};
	}

	bodies(): Iterable<BodyView> {
		return this.station?.scene.bodies() ?? [];
	}

	/** Any object that exists, in the vault's universe or in one of the real places. */
	resolve(id: string): CosmosNode | undefined {
		return this.model?.byId.get(id) ?? placeNode(id);
	}

	/** The fullest solar systems of the vault, which circle the black hole. */
	private companions(): SystemNode[] {
		return [...(this.model?.byId.values() ?? [])]
			.filter((node): node is SystemNode => node.kind === 'system')
			.sort((a, b) => b.noteCount - a.noteCount)
			.slice(0, MAX_COMPANIONS);
	}

	/** The Solar System, while the camera is in it. */
	get solarSystem(): SolarSystemScene | null {
		const scene = this.station?.scene;
		return scene instanceof SolarSystemScene ? scene : null;
	}

	resetTime(): void {
		this.solarSystem?.resetTime(this.clocks.orbit);
		this.wake();
	}

	find(id: string): BodyView | undefined {
		return this.station?.scene.find(id);
	}

	// --- Lifecycle -------------------------------------------------------------------

	/** Whether the view can be seen at all. */
	setVisible(visible: boolean): void {
		this.visible = visible;
		this.start();
	}

	/** Whether the user is working in this view. */
	setActive(active: boolean): void {
		this.active = active;
		this.wake();
	}

	settingsChanged(changed: ReadonlySet<SettingKey>): void {
		if (changed.has('connectionLimit') && this.station) this.station.stringsStale = true;
		if (REBUILD_KEYS.some((key) => changed.has(key))) this.rebuildQueued = true;
		this.start();
		this.wake();
	}

	/** Releases generated textures; the current scene is built again. */
	clearCache(): void {
		this.renderer.textures.clear();
		this.rebuildQueued = true;
	}

	/** Forces drawing even if nothing moves. */
	wake(): void {
		this.stillSince = 0;
	}

	private get running(): boolean {
		return this.settings.enabled && (this.visible || !this.settings.pauseWhenHidden);
	}

	private start(): void {
		if (this.loop !== 0 || !this.running) return;
		this.last = 0;
		this.loop = this.window.requestAnimationFrame(this.tick);
	}

	dispose(): void {
		this.window.cancelAnimationFrame(this.loop);
		this.loop = -1;
		this.journey = 0;
		if (this.leaving) discard(this.leaving.station);
		if (this.station) discard(this.station);
		this.station = null;
		this.renderer.dispose();
		this.canvas.remove();
	}

	// --- Model -------------------------------------------------------------------------

	/** Shows a new version of the universe. The camera stays where it is if that place still exists. */
	setModel(model: CosmosModel, start?: Viewpoint | null, place?: PlaceId | null): void {
		const previous = this.model;
		this.model = model;
		this.wake();
		const { station } = this;
		if (!station) {
			void this.open(start && this.valid(start) ? start : null, place ?? null);
			return;
		}
		// Real places do not depend on the vault.
		if (isPlace(station.scene.node)) return;
		const here = model.byId.get(station.scene.node.id);
		const grown = previous !== null && previous.stage !== model.stage && previous.root.id === station.scene.node.id;
		const old = station.scene.node;
		if (here?.kind === 'galaxy' && old.kind === 'galaxy' && (here.traits.model !== old.traits.model || here.traits.type !== old.traits.type)) {
			// Another galaxy: leave this one behind and fly into the new one.
			void this.travel(here, null, 'out');
			return;
		}
		if (here && isSceneNode(here) && here.kind === station.scene.node.kind && !grown) {
			station.scene.sync(here);
			station.stringsStale = true;
			if (station.focus && !model.byId.has(station.focus)) this.focus(null);
			return;
		}
		// The place is gone or no longer the outermost scale: pull back into the new surroundings.
		this.events.log?.('stage', previous?.stage, '->', model.stage);
		void this.travel(model.root, null, 'out');
	}

	private valid(point: Viewpoint): boolean {
		const node = this.model?.byId.get(point.scene);
		return node !== undefined && isSceneNode(node);
	}

	private async open(point: Viewpoint | null, place: PlaceId | null): Promise<void> {
		const { model } = this;
		if (!model) return;
		const elsewhere = place && placeNode(place);
		const node = elsewhere && isSceneNode(elsewhere) ? elsewhere : ((point && (model.byId.get(point.scene) as SceneNode)) ?? model.root);
		const trip = ++this.journey;
		const station = await this.build(node);
		if (trip !== this.journey) {
			discard(station);
			return;
		}
		this.station = station;
		this.journey = 0;
		this.updateStation(station, 0);
		if (point && node.id === point.scene) {
			station.focus = point.focus && station.scene.find(point.focus) ? point.focus : null;
			station.controls.jump(this.anchorFor(station, station.focus), point.pose);
			this.limit(station);
		} else {
			const home = this.homePose(station.scene);
			station.controls.jump(this.anchorFor(station, null), { ...home, distance: home.distance * (this.gentle ? 2.6 : 1) });
			station.controls.fly(this.anchorFor(station, null), home, this.gentle ? 4 : 0);
		}
		this.events.sceneChanged?.(node);
	}

	// --- Travel ----------------------------------------------------------------------------

	private get gentle(): boolean {
		return this.settings.smoothTransitions && !this.reducedMotion;
	}

	/** Moves to an object. `enter` goes inside systems, galaxies and universes; `look` stays outside. */
	async goTo(id: string, mode: 'look' | 'enter', pose?: Pose): Promise<void> {
		const node = this.resolve(id);
		if (!node || !this.station) return;
		const inside = mode === 'enter' && isSceneNode(node);
		// Looking at the star of the system the camera is already in does not leave the system.
		const ownStar = mode === 'look' && node.kind === 'system' && this.station.scene.node.id === id;
		const scene: SceneNode = inside || ownStar ? node : (containingScene(node) ?? (this.model as CosmosModel).root);
		const focus = inside || (scene.id === id && !ownStar) ? null : id;
		if (scene.id === this.station.scene.node.id) {
			this.focus(focus, pose);
			return;
		}
		const direction = isAncestor(this.station.scene.node, scene) || isPlace(scene) ? 'in' : 'out';
		await this.travel(scene, focus, direction, pose);
	}

	/** Turns to an object in the current scene, or to the scene as a whole. */
	focus(id: string | null, pose?: Pose): void {
		const { station } = this;
		if (!station) return;
		const body = id ? station.scene.find(id) : undefined;
		station.focus = body ? id : null;
		this.limit(station);
		const target = pose ?? (body ? this.closeUp(station, body) : this.homePose(station.scene));
		station.controls.fly(this.anchorFor(station, station.focus), target, this.gentle ? 2.2 : 0);
		this.wake();
	}

	private async travel(node: SceneNode, focus: string | null, direction: 'in' | 'out', pose?: Pose): Promise<void> {
		const from = this.station;
		if (!from) return;
		const trip = ++this.journey;
		this.wake();
		const building = this.build(node);
		// The first half of the flight hides the time it takes to prepare the next scene.
		const flight = new Promise<void>((resolve) => {
			const time = this.gentle ? 1.5 : 0;
			if (direction === 'in') {
				const gate = this.gateTo(from.scene, node);
				const { controls } = from;
				controls.minDistance = 1e-9;
				if (gate) controls.fly(this.anchorFor(from, gate.node.id), { distance: gate.radius * (gate.node.kind === 'system' ? 5 : 1.6) }, time, resolve);
				else resolve();
			} else {
				from.controls.fly(this.anchorFor(from, null), { distance: from.scene.homeDistance * 2.6 }, time, resolve);
			}
		});
		const [next] = await Promise.all([building, flight]);
		if (trip !== this.journey || this.station !== from) {
			discard(next);
			return;
		}
		// Objects take their places before the camera decides where to look from.
		this.updateStation(next, 0);
		next.focus = focus && next.scene.find(focus) ? focus : null;
		const target = next.focus ? next.scene.find(next.focus) : undefined;
		const end = pose ?? (target ? this.closeUp(next, target) : this.homePose(next.scene));
		const { yaw, pitch } = from.controls.pose;
		if (this.gentle) {
			// Keep looking in the same direction, so the change of scale feels like one movement.
			const origin = direction === 'out' ? this.gateTo(next.scene, from.scene.node) : undefined;
			if (origin) next.controls.jump(this.anchorFor(next, origin.node.id), { yaw, pitch, distance: origin.radius * (origin.node.kind === 'system' ? 7 : 2) });
			else next.controls.jump(this.anchorFor(next, null), { yaw, pitch, distance: next.scene.homeDistance * 4.5 });
			next.controls.fly(this.anchorFor(next, next.focus), end, 3);
			if (this.leaving) discard(this.leaving.station);
			this.leaving = { station: from, time: 0, duration: from.scene.node.id === node.id ? 2 : 1.1 };
			// The old camera keeps moving while its picture fades.
			const gate = direction === 'in' ? this.gateTo(from.scene, node)?.node.id : undefined;
			from.controls.fly(this.anchorFor(from, gate ?? null), { distance: from.controls.distance * (direction === 'in' ? 0.4 : 1.7) }, 1.4);
		} else {
			next.controls.jump(this.anchorFor(next, next.focus), end);
			discard(from);
		}
		this.station = next;
		this.limit(next);
		this.journey = 0;
		this.events.sceneChanged?.(node);
	}

	/** Creates a scene and compiles its shaders in the background, so its first frame does not stall. */
	private async build(node: SceneNode): Promise<Station> {
		const { textures } = this.renderer;
		const noise = await this.renderer.prepare();
		if (node.kind === 'system') await textures.prepareReal();
		const moonSize = { low: 512, medium: 512, high: 1024, ultra: 2048 }[this.settings.planetTextureQuality];
		let scene: CosmosScene;
		if (node.id === SOL && node.kind === 'system') scene = new SolarSystemScene(node, textures, noise, this.settings.solarScale, this.clocks.orbit);
		else if (node.kind === 'system') scene = new SystemScene(node, textures, moonSize, noise);
		else if (node.kind === 'galaxy') scene = new GalaxyScene(node, textures, noise);
		else if (node.kind === 'universe') scene = new UniverseScene(node, textures);
		else if (node.kind === 'multiverse') scene = new MultiverseScene(node, textures, noise);
		else scene = new BlackHoleScene(node, textures, noise, this.companions());
		this.events.log?.('scene', node.kind, node.name);
		const camera = new PerspectiveCamera(FIELD_OF_VIEW, this.width / this.height, 0.1, 10000);
		const star = node.kind === 'system' ? starTint(node.traits.temperature) : null;
		const strings = new ConnectionField(scene.radius, node.kind === 'system' ? node.traits.radius : 0, star ? new Vector3(star.r, star.g, star.b) : new Vector3(1, 0.86, 0.68));
		scene.layers.main.add(strings.mesh);
		const { back, volume, main } = scene.layers;
		await Promise.all([back, volume, main].map((layer) => this.renderer.gl.compileAsync(layer, camera)));
		return { scene, camera, eye: camera.clone(), origin: new Vector3(), controls: new CameraController(), focus: null, strings, stringsStale: true };
	}

	private limit({ controls, scene, focus }: Station): void {
		const body = focus ? scene.find(focus) : undefined;
		controls.minDistance = body ? body.radius * (body.node.kind === 'planet' || body.node.kind === 'moon' ? 1.18 : 1.1) : scene.closest;
		controls.maxDistance = scene.homeDistance * 2.4 * this.narrowness;
		controls.reach = scene.radius * 1.2;
	}

	private anchorFor(station: Station, id: string | null): Anchor {
		if (!id) return (out) => out.copy(station.scene.centre);
		const known = new Vector3();
		return (out) => {
			const body = station.scene.find(id);
			if (body) known.copy(body.position);
			out.copy(known);
		};
	}

	private homePose(scene: CosmosScene): Pose {
		const angle = HOME_ANGLES[this.settings.cameraPosition];
		// A disc seen too flat hides its arms.
		const model = scene.node.kind === 'galaxy' ? scene.node.traits.model : undefined;
		const flattering = model ? GALAXIES[model].view : 0.7;
		const pitch = scene.node.kind === 'galaxy' && this.settings.cameraPosition === 'cinematic' ? flattering : angle.pitch;
		return { yaw: this.clearestYaw(scene, angle.yaw, pitch), pitch, distance: scene.homeDistance * (scene.node.kind === 'galaxy' ? 1 + 0.16 * Math.sin(pitch) : 1) * this.settings.defaultZoom * this.narrowness };
	}

	/** Tall panes show less at the sides, so the camera steps back. */
	private get narrowness(): number {
		return clamp((1.5 * this.host.clientHeight) / Math.max(1, this.host.clientWidth), 1, 2.4);
	}

	/** With only a few large objects, picks the direction from which none hides another. */
	private clearestYaw(scene: CosmosScene, fallback: number, pitch: number): number {
		const bodies = scene.node.kind === 'multiverse' || scene.node.kind === 'universe' ? [...scene.bodies()].filter(({ node }) => node.kind !== 'cluster') : [];
		if (bodies.length < 2 || bodies.length > 14) return fallback;
		let best = { yaw: fallback, gap: -Infinity };
		for (let i = 0; i < 24; i++) {
			const yaw = fallback + (i * Math.PI) / 12;
			const seen = bodies.map(({ position: { x, y, z }, radius }) => ({
				x: x * Math.cos(yaw) - z * Math.sin(yaw),
				y: y * Math.cos(pitch) - (x * Math.sin(yaw) + z * Math.cos(yaw)) * Math.sin(pitch),
				radius,
			}));
			let gap = Infinity;
			seen.forEach((a, j) => seen.slice(j + 1).forEach((b) => (gap = Math.min(gap, Math.hypot(a.x - b.x, a.y - b.y) / (a.radius + b.radius)))));
			if (gap > best.gap + 0.02) best = { yaw, gap };
		}
		return best.yaw;
	}

	private closeUp(station: Station, body: BodyView): Pose {
		const { yaw, pitch } = station.controls.pose;
		const { node, radius, position } = body;
		if (node.kind === 'planet' || node.kind === 'moon') {
			// Arrive on the day side with the terminator in view.
			const sunward = Math.atan2(-position.x, -position.z);
			const reach = node.kind === 'planet' ? Math.max(radius * (node.source.type === 'real' ? (this.shift > 0 && this.width <= 760 ? 8 : 4.3) : 3.8), Math.min(node.traits.extent * 1.5, radius * 6.5)) : radius * 6;
			return { yaw: sunward + 0.95, pitch: 0.24, distance: reach };
		}
		const factor = { blackhole: 1, system: station.scene.node.kind === 'system' ? 4.4 : 26, galaxy: 3.4, cluster: 2.8, universe: 3.2, multiverse: 3 }[node.kind];
		return { yaw, pitch: clamp(pitch, 0.12, 0.7), distance: radius * factor };
	}

	/** The object in `scene` that contains `node`. */
	private gateTo(scene: CosmosScene, node: CosmosNode): BodyView | undefined {
		for (let at: CosmosNode | null = this.resolve(node.id) ?? node; at; at = at.parent) {
			const body = scene.find(at.id);
			if (body && at.id !== scene.node.id) return body;
		}
		return undefined;
	}

	// --- Frame loop ----------------------------------------------------------------------------

	private readonly tick = (now: number): void => {
		this.loop = 0;
		if (!this.running) return;
		this.loop = this.window.requestAnimationFrame(this.tick);
		const limit = Number(this.settings.frameLimit);
		const elapsed = this.last === 0 ? 16 : now - this.last;
		if (limit > 0 && elapsed < 1000 / limit - 3) return;
		this.last = now;
		const { station } = this;
		if (!station) return;
		const dt = Math.min(elapsed / 1000, 0.1);
		this.advanceClocks(dt);
		if (this.idle(now, station)) return;
		this.monitor.sample(elapsed, limit, this.settings.autoPerformance);
		this.draw(station, dt);
		this.events.frame?.(dt);
		this.checkZoom(station);
		if (this.rebuildQueued && this.journey === 0 && !this.leaving) this.rebuild(station);
	};

	private advanceClocks(dt: number): void {
		const { settings, clocks } = this;
		const still = this.userPaused || this.reducedMotion || (settings.pauseWhenInactive && !this.active);
		this.motion = still ? 0 : dt * settings.speed;
		if (still) return;
		const step = this.motion;
		if (settings.orbits) clocks.orbit += step;
		if (settings.planetRotation) clocks.planetSpin += step;
		if (settings.moonRotation) clocks.moonSpin += step;
		if (settings.stellarRotation) clocks.starSpin += step;
		if (settings.galacticRotation) clocks.galaxy += step;
		if (settings.nebulaMotion) clocks.nebula += step;
		clocks.star += step;
	}
	private motion = 0;

	/** When nothing can have changed, one frame per second is plenty. */
	private idle(now: number, station: Station): boolean {
		const { yaw, pitch, distance } = station.controls.pose;
		const pose = `${yaw.toFixed(5)} ${pitch.toFixed(5)} ${distance.toPrecision(6)}`;
		const busy = this.motion > 0 || pose !== this.lastPose || station.controls.flying || this.leaving !== null || this.journey > 0 || this.renderer.textures.pending > 0 || this.fade < 1 || station.strings.busy;
		this.lastPose = pose;
		if (busy || this.stillSince === 0) {
			this.stillSince = now;
			return false;
		}
		if (now - this.stillSince < 3000) return false;
		if (now - this.lastDrawn < 1000) return true;
		this.lastDrawn = now;
		return false;
	}

	private draw(station: Station, dt: number): void {
		const { settings } = this;
		const density = this.window.devicePixelRatio || 1;
		this.width = Math.max(1, this.host.clientWidth);
		this.height = Math.max(1, this.host.clientHeight);
		this.renderer.resize(this.width, this.height, density, settings, this.monitor.scale);
		this.renderer.textures.work(dt * 1000);
		this.updateStation(station, dt);
		let mix = 0;
		const { leaving } = this;
		if (leaving) {
			leaving.time += dt;
			mix = 1 - clamp(leaving.time / leaving.duration, 0, 1);
			if (mix <= 0) {
				discard(leaving.station);
				this.leaving = null;
			} else this.updateStation(leaving.station, dt);
		}
		this.fade = Math.min(1, this.fade + dt * 0.8);
		this.renderer.render(
			{ layers: station.scene.layers, camera: station.eye },
			this.leaving ? { layers: this.leaving.station.scene.layers, camera: this.leaving.station.eye } : null,
			mix * mix * (3 - 2 * mix),
			settings,
			this.fade,
		);
	}

	/** Moves the picture aside while a report covers the right part of the view. */
	shift = 0;
	private shifted = 0;
	private raised = 0;
	/** Pixels by which the centre of the picture currently lies left of and above the middle. */
	get offset(): { x: number; y: number } {
		return { x: this.shifted, y: this.raised };
	}

	private applyShift(camera: PerspectiveCamera, dt: number): void {
		// Reports lie on the right of wide panes and along the bottom of narrow ones.
		const wide = this.width > 760;
		const ease = dt > 0 ? damping(5, dt) : 0;
		this.shifted += ((this.shift > 0 && wide ? Math.min(230, this.width * 0.2) : 0) - this.shifted) * ease;
		this.raised += ((this.shift > 0 && !wide ? this.height * 0.28 : 0) - this.raised) * ease;
		if (this.shifted + this.raised > 0.5) camera.setViewOffset(this.width, this.height, this.shifted, this.raised, this.width, this.height);
		else if (camera.view) camera.clearViewOffset();
	}

	private updateStation(station: Station, dt: number): void {
		const { camera, controls, scene } = station;
		camera.aspect = this.width / this.height;
		this.applyShift(camera, dt);
		controls.limited = this.settings.limitCamera;
		// A slightly wider view while crossing large distances gives a sense of speed.
		camera.fov = FIELD_OF_VIEW + (this.gentle ? controls.rush * 9 : 0);
		controls.update(dt, camera);
		if (scene.floating) station.origin.copy(controls.focusPoint);
		const { eye, origin } = station;
		eye.copy(camera, false);
		eye.position.sub(origin);
		eye.updateMatrixWorld();
		const frame: Frame = {
			clocks: this.clocks,
			dt,
			starDt: this.motion,
			origin,
			focus: controls.focusPoint,
			camera,
			pixelHeight: this.renderer.pixelHeight,
			settings: this.settings,
			marchSteps: this.renderer.marchSteps(this.settings),
			focusId: station.focus,
		};
		scene.update(frame);
		if (station.stringsStale) this.tieStrings(station);
		station.strings.update(frame, this.settings.connections ? this.settings.connectionStrength : 0);
	}

	/** Ties the links of the vault to the bodies of a scene. */
	private tieStrings(station: Station): void {
		station.stringsStale = false;
		const { model, links } = this;
		const { node } = station.scene;
		if (!model || !links || node.source.type === 'real') return;
		const find = (id: string): BodyView | undefined => station.scene.find(id);
		const edges = sceneEdges(links, model, node, (id) => find(id) !== undefined);
		// A folder holds on to its notes; these strings only show when either is pointed at.
		const families = node.children.flatMap((child) => (child.kind === 'planet' ? child.children.map((moon): [string, string] => [child.id, moon.id]) : []));
		station.strings.sync(edges, families, find, this.settings.connectionLimit);
		this.events.log?.('connections', edges.length);
	}

	/** Shows which notes and folders belong together with an object: its links, or those of everything in it. */
	highlight(id: string | null): void {
		if (id === this.highlighted) return;
		this.highlighted = id;
		const ids = new Set<string>();
		const add = (node: CosmosNode | undefined): void => {
			if (!node) return;
			ids.add(node.id);
			node.children.forEach(add);
		};
		if (id && id !== this.station?.scene.node.id) add(this.resolve(id));
		this.station?.strings.highlight(ids);
		this.wake();
	}

	/** Bodies tied to the highlighted object. */
	get connected(): ReadonlySet<string> {
		return this.station?.strings.connected ?? NOTHING;
	}

	setLinks(links: LinkGraph): void {
		this.links = links;
		if (this.station) this.station.stringsStale = true;
		this.wake();
	}

	/** Zooming far enough in or out continues into the neighbouring scale. */
	private checkZoom({ controls, focus, scene }: Station): void {
		if (controls.flying || this.journey > 0) return;
		if (controls.pose.distance > controls.maxDistance) {
			controls.zoom(Math.log(controls.maxDistance / controls.pose.distance));
			this.events.zoomedThrough?.('out');
			return;
		}
		const body = focus ? scene.find(focus) : undefined;
		if (body && body.node.id !== scene.node.id && isSceneNode(body.node) && controls.pose.distance < body.radius * (body.node.kind === 'system' ? 9 : 1.7)) this.events.zoomedThrough?.('in');
	}

	/** Builds the current scene again without moving the camera. */
	private rebuild(station: Station): void {
		this.rebuildQueued = false;
		const trip = ++this.journey;
		void this.build(station.scene.node).then((next) => {
			const { pose } = station.controls;
			if (trip !== this.journey || this.station !== station) {
				discard(next);
				return;
			}
			next.focus = station.focus;
			next.controls.jump(this.anchorFor(next, next.focus), pose);
			this.limit(next);
			this.leaving = { station, time: 0, duration: 0.6 };
			this.station = next;
			this.journey = 0;
		});
	}
}

/** Frees everything a station holds on the GPU. */
function discard({ scene, strings }: Station): void {
	strings.dispose();
	scene.dispose();
}

/** The innermost object with a scene of its own that contains `node`. */
export function containingScene(node: CosmosNode): SceneNode | null {
	for (let at = node.parent; at; at = at.parent) if (isSceneNode(at)) return at;
	return null;
}

function isAncestor(maybe: CosmosNode, node: CosmosNode): boolean {
	for (let at = node.parent; at; at = at.parent) if (at.id === maybe.id) return true;
	return false;
}
