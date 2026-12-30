import type { CosmosEngine } from '../core/CosmosEngine';
import { displayName } from '../navigation/SearchController';
import { project, type Projected } from '../navigation/ObjectInteraction';
import type { BodyView } from '../rendering/scenes/CosmosScene';
import type { CosmosSettings } from '../settings/SettingsTypes';
import type { CosmosNode } from '../types';
import { clamp, smoothstep } from '../utils/MathUtils';

const MAX_LABELS = 48;
const LINE = 16;

interface Label {
	element: HTMLElement;
	id: string;
	shown: number;
	text: string;
}

interface Candidate extends Projected {
	body: BodyView;
	strength: number;
	rank: number;
}

/** Names next to objects. Elements are reused, and names that would overlap a more important one stay hidden. */
export class LabelLayer {
	private readonly element: HTMLElement;
	private readonly labels: Label[] = [];
	private skip = 0;

	constructor(
		parent: HTMLElement,
		private readonly engine: CosmosEngine,
		private readonly settings: Readonly<CosmosSettings>,
	) {
		this.element = parent.createDiv({ cls: 'cosmos-labels' });
	}

	private allowed(node: CosmosNode): boolean {
		const { settings } = this;
		if (node.source.type === 'file') return node.parent?.kind === 'planet' ? settings.labelMoons : settings.labelFiles;
		return node.kind === 'planet' ? settings.labelPlanets : settings.labelFolders;
	}

	/** Call once per frame. */
	update(dt: number): void {
		const { engine, settings } = this;
		this.element.toggle(settings.showLabels);
		if (!settings.showLabels) return;
		const focus = engine.focusId;
		const focused = focus ? engine.find(focus)?.node : undefined;
		// Choosing labels is the expensive part; moving the chosen ones happens every frame.
		if (this.skip-- <= 0) {
			this.skip = 5;
			this.choose(this.candidates(focused), focus);
		}
		const at: Projected = { x: 0, y: 0, depth: 0, radius: 0 };
		for (const label of this.labels) {
			const body = label.id ? engine.find(label.id) : undefined;
			const visible = body && project(engine, body, at);
			const goal = visible ? 1 : 0;
			label.shown = clamp(label.shown + (goal > label.shown ? dt * 4 : -dt * 6), 0, 1);
			label.element.style.opacity = String(label.shown * (label.id === focus ? 1 : 0.78));
			if (!visible) continue;
			const text = settings.showDistances ? `${displayName(body.node)}  ${formatDistance(at.depth)}` : displayName(body.node);
			if (text !== label.text) label.element.setText((label.text = text));
			const edge = Math.min(at.radius, engine.size.height * 0.45);
			label.element.style.transform = `translate(${Math.round(at.x + edge * 0.72 + 8)}px, ${Math.round(at.y - edge * 0.72 - LINE)}px)`;
		}
	}

	private candidates(focused: CosmosNode | undefined): Candidate[] {
		const { engine, settings } = this;
		const { width, height } = engine.size;
		const home = engine.solarSystem ? undefined : engine.scene?.id;
		const found: Candidate[] = [];
		const covers: Projected[] = [];
		for (const body of engine.bodies()) {
			const { node } = body;
			const at: Projected = { x: 0, y: 0, depth: 0, radius: 0 };
			if (!project(engine, body, at)) continue;
			if (at.radius > 14 && node.kind !== 'universe' && node.kind !== 'galaxy') covers.push(at);
			if (at.x < 0 || at.y < 0 || at.x > width || at.y > height) continue;
			if (!this.allowed(node) || node.id === home) continue;
			// Small things only introduce themselves up close.
			const need = (node.source.type === 'file' && node.kind === 'moon' ? 2.6 : node.kind === 'system' ? 0.9 : 1.1) / settings.labelDistance;
			const tied = engine.connected.has(node.id);
			const close = tied || engine.solarSystem !== null && node.kind === 'planet' && (node.parent?.kind === 'system' || node.parent?.id === focused?.id || node.parent?.id === focused?.parent?.id) || focused && (node.id === focused.id || node.parent?.id === focused.id);
			const strength = node.kind === 'cluster' || tied || (close && engine.solarSystem) ? 1 : smoothstep(need * 0.8, need * 1.4, at.radius * (close ? 2.5 : 1));
			if (strength <= 0.05) continue;
			found.push({ ...at, body, strength, rank: body.weight + at.radius * 0.6 + (node.id === focused?.id ? 1e6 : tied ? 5000 : close ? 1000 : 0) });
		}
		// Names of things behind a planet or star stay hidden with them.
		const hidden = (item: Candidate): boolean => covers.some((cover) => cover.depth < item.depth && Math.hypot(cover.x - item.x, cover.y - item.y) < cover.radius);
		return found.filter((item) => !hidden(item)).sort((a, b) => b.rank - a.rank);
	}

	private choose(candidates: Candidate[], focus: string | null): void {
		const taken: { x: number; y: number; width: number }[] = [];
		const wanted = new Map<string, Candidate>();
		for (const candidate of candidates) {
			if (wanted.size >= MAX_LABELS) break;
			const box = { x: candidate.x + candidate.radius * 0.72 + 8, y: candidate.y - candidate.radius * 0.72 - LINE, width: displayName(candidate.body.node).length * 6.6 + 10 };
			const blocked = taken.some((other) => box.x < other.x + other.width && other.x < box.x + box.width && Math.abs(box.y - other.y) < LINE);
			if (blocked && candidate.body.node.id !== focus) continue;
			taken.push(box);
			wanted.set(candidate.body.node.id, candidate);
		}
		for (const label of this.labels) {
			if (wanted.delete(label.id)) continue;
			label.id = '';
		}
		for (const [id, { body }] of wanted) {
			let label = this.labels.find((item) => item.id === '' && item.shown <= 0.02);
			if (!label) {
				if (this.labels.length >= MAX_LABELS * 1.5) break;
				label = { element: this.element.createDiv({ cls: 'cosmos-label' }), id: '', shown: 0, text: '' };
				this.labels.push(label);
			}
			label.id = id;
			label.element.toggleClass('is-note', body.node.source.type === 'file');
			label.element.toggleClass('is-focused', id === focus);
		}
		for (const label of this.labels) if (label.id) label.element.toggleClass('is-focused', label.id === focus);
	}
}

/** Distances use the units of the scene, which have no counterpart in kilometres. */
const formatDistance = (distance: number): string => (distance < 10 ? distance.toFixed(1) : Math.round(distance).toLocaleString());
