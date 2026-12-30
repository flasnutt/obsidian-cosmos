import { bodyOf, moonsOf, BODY_IDS, type BodyId } from '../data/solarSystem';

const MAIN = BODY_IDS.filter((id) => bodyOf(id).class !== 'moon');

/** Names of all real bodies along the bottom, with the moons of the current planet above. */
export class SolarDock {
	private readonly element: HTMLElement;
	private readonly moons: HTMLElement;
	private readonly planets: HTMLElement;
	private shown = '';

	constructor(
		parent: HTMLElement,
		private readonly go: (id: BodyId) => void,
	) {
		this.element = parent.createDiv({ cls: 'cosmos-dock', attr: { role: 'navigation', 'aria-label': 'Solar System' } });
		this.moons = this.element.createDiv({ cls: 'cosmos-dock-row is-moons' });
		this.planets = this.element.createDiv({ cls: 'cosmos-dock-row' });
		this.element.hide();
	}

	update(visible: boolean, focus: BodyId | null): void {
		const key = `${visible}:${focus}`;
		if (key === this.shown) return;
		this.shown = key;
		this.element.toggle(visible);
		if (!visible) return;
		const body = focus ? bodyOf(focus) : null;
		const planet = body?.class === 'moon' ? body.parent : focus;
		this.fill(this.planets, MAIN, [planet]);
		this.fill(this.moons, planet && planet !== 'sun' ? moonsOf(planet).map(({ id }) => id) : [], [focus]);
	}

	private fill(row: HTMLElement, ids: readonly BodyId[], current: (BodyId | null)[]): void {
		row.empty();
		for (const id of ids) {
			const item = row.createEl('button', { cls: 'cosmos-dock-item', text: bodyOf(id).name });
			item.toggleClass('is-current', current.includes(id));
			item.addEventListener('click', () => this.go(id));
		}
	}
}
