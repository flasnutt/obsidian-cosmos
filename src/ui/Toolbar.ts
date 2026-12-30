import { setIcon } from 'obsidian';
import type { CosmosNode } from '../types';
import { displayName } from '../navigation/SearchController';

export interface ToolbarEvents {
	back: () => void;
	forward: () => void;
	up: () => void;
	home: () => void;
	search: () => void;
	pause: () => void;
	settings: () => void;
	solar: () => void;
	blackHole: () => void;
	universe: () => void;
	now: () => void;
	go: (node: CosmosNode) => void;
}

export interface ToolbarState {
	canGoBack: boolean;
	canGoForward: boolean;
	canGoUp: boolean;
	paused: boolean;
	stage: string | null;
	counts: string | null;
	/** Where the camera is: in the vault's universe or in one of the real places. */
	place: 'universe' | 'solar' | 'blackhole';
	/** Moment shown in the Solar System. */
	date: string | null;
	/** From the outermost scale to the current one. */
	trail: CosmosNode[];
}

/** Buttons along the top: where you are on the left, what you can do on the right. */
export class Toolbar {
	private readonly trail: HTMLElement;
	private readonly note: HTMLElement;
	private readonly date: HTMLElement;
	private readonly buttons = new Map<string, HTMLButtonElement>();

	constructor(
		parent: HTMLElement,
		private readonly events: ToolbarEvents,
	) {
		const bar = parent.createDiv({ cls: 'cosmos-toolbar' });
		const left = bar.createDiv({ cls: 'cosmos-toolbar-group' });
		this.add(left, 'back', 'arrow-left', 'Back', events.back);
		this.add(left, 'forward', 'arrow-right', 'Forward', events.forward);
		this.add(left, 'up', 'zoom-out', 'Zoom out to the next scale', events.up);
		this.trail = left.createDiv({ cls: 'cosmos-trail', attr: { role: 'navigation', 'aria-label': 'Location' } });
		const right = bar.createDiv({ cls: 'cosmos-toolbar-group' });
		this.note = right.createDiv({ cls: 'cosmos-toolbar-note' });
		this.date = right.createEl('button', { cls: 'cosmos-date', attr: { 'aria-label': 'Return to the present' } });
		this.date.addEventListener('click', events.now);
		this.add(right, 'solar', 'sun', 'The real Solar System', events.solar);
		this.add(right, 'blackhole', 'circle-dot', 'Black hole', events.blackHole);
		this.add(right, 'search', 'search', 'Search', events.search);
		this.add(right, 'pause', 'pause', 'Pause', events.pause);
		this.add(right, 'home', 'home', 'Reset view', events.home);
		this.add(right, 'settings', 'settings', 'Cosmos settings', events.settings);
	}

	private add(parent: HTMLElement, id: string, icon: string, label: string, run: () => void): void {
		const button = parent.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': label } });
		setIcon(button, icon);
		button.addEventListener('click', run);
		this.buttons.set(id, button);
	}

	update(state: ToolbarState): void {
		const enable = (id: string, enabled: boolean): void => {
			const button = this.buttons.get(id);
			if (button) button.disabled = !enabled;
		};
		enable('back', state.canGoBack);
		enable('forward', state.canGoForward);
		enable('up', state.canGoUp);
		const pause = this.buttons.get('pause');
		if (pause) {
			setIcon(pause, state.paused ? 'play' : 'pause');
			pause.setAttribute('aria-label', state.paused ? 'Resume' : 'Pause');
		}
		this.note.setText([state.stage, state.counts].filter(Boolean).join(' · '));
		for (const [id, place] of [['solar', 'solar'], ['blackhole', 'blackhole']] as const) this.buttons.get(id)?.toggleClass('is-active', state.place === place);
		this.setDate(state.date);
		this.trail.empty();
		if (state.place !== 'universe') {
			const home = this.trail.createEl('button', { cls: 'cosmos-trail-step is-return', text: 'My universe' });
			home.addEventListener('click', this.events.universe);
			this.trail.createSpan({ cls: 'cosmos-trail-gap', text: '/' });
		}
		state.trail.forEach((node, i) => {
			if (i > 0) this.trail.createSpan({ cls: 'cosmos-trail-gap', text: '/' });
			const last = i === state.trail.length - 1;
			const step = this.trail.createEl('button', { cls: 'cosmos-trail-step', text: displayName(node) });
			step.toggleClass('is-current', last);
			step.addEventListener('click', () => this.events.go(node));
		});
	}

	setDate(date: string | null): void {
		this.date.toggle(date !== null);
		if (date) this.date.setText(date);
	}
}
