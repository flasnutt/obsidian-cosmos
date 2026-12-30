import { setIcon } from 'obsidian';
import { AU, BODY_IDS, bodyOf, moonsOf, positionOf, type BodyId, type RealBody } from '../data/solarSystem';
import { REPORTS } from '../data/reports';

export interface ReportEvents {
	/** Fly to a body and show its report. */
	go: (id: BodyId) => void;
	close: () => void;
	/** Moment shown in the scene, in days since J2000. */
	days: () => number;
}

const LIGHT_SPEED = 299_792.458;
const G = 6.6743e-11;
const EARTH = bodyOf('earth');

const number = (value: number, digits = 0): string => value.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
/** Three meaningful digits, whatever the size. */
const short = (value: number): string => number(value, value >= 100 ? 0 : value >= 10 ? 1 : value >= 1 ? 2 : 4);

/** Large distances rounded to what is worth reading. */
function distance(km: number): string {
	return km >= 1e9 ? `${number(km / 1e9, 2)} billion km` : km >= 1e6 ? `${number(km / 1e6, 2)} million km` : `${number(km)} km`;
}

function duration(hours: number): string {
	const h = Math.abs(hours);
	if (h < 48) return `${Math.floor(h)} h ${Math.round((h % 1) * 60)} min`;
	return `${number(h / 24, h < 2400 ? 1 : 0)} days`;
}

function year(days: number): string {
	const d = Math.abs(days);
	return d < 2 ? `${number(d * 24, 1)} hours` : d < 700 ? `${number(d, d < 100 ? 1 : 0)} days` : `${number(d / 365.25, 1)} years`;
}

function lightTime(km: number): string {
	const seconds = km / LIGHT_SPEED;
	return seconds < 90 ? `${number(seconds, 1)} seconds` : seconds < 5400 ? `${number(seconds / 60, 1)} minutes` : `${number(seconds / 3600, 1)} hours`;
}

function mass(kg: number): string {
	const power = Math.floor(Math.log10(kg));
	const raised = [...String(power)].map((digit) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(digit)]).join('');
	return `${number(kg / 10 ** power, 2)} × 10${raised} kg`;
}

const orbitDays = (body: RealBody): number => (body.orbit ? (360 / body.orbit.rate) * 36525 : (body.moonOrbit?.period ?? 0));

/** Time from one noon to the next, which differs from the rotation because the body also moves around the Sun. */
function solarDay(body: RealBody): number | null {
	if (!body.orbit) return null;
	const turns = 24 / body.rotation;
	return 24 / Math.abs(turns - 1 / orbitDays(body));
}

const CLASS_NAMES = { star: 'Star', planet: 'Planet', 'dwarf planet': 'Dwarf planet', moon: 'Moon' };

/** A scientific report on one real body, beside the body itself. */
export class ReportPanel {
	private readonly element: HTMLElement;
	current: BodyId | null = null;

	constructor(
		parent: HTMLElement,
		private readonly events: ReportEvents,
	) {
		this.element = parent.createDiv({ cls: 'cosmos-panel cosmos-report', attr: { role: 'dialog', 'aria-label': 'Report', tabindex: '-1' } });
		this.element.hide();
		this.element.addEventListener('keydown', (event) => {
			if (event.key === 'Escape') this.events.close();
			else if (event.key === 'ArrowRight') this.step(1);
			else if (event.key === 'ArrowLeft') this.step(-1);
			else return;
			event.stopPropagation();
			event.preventDefault();
		});
	}

	hide(): void {
		this.current = null;
		this.element.hide();
	}

	private step(by: number): void {
		if (!this.current) return;
		const at = BODY_IDS.indexOf(this.current) + by;
		this.events.go(BODY_IDS[(at + BODY_IDS.length) % BODY_IDS.length] as BodyId);
	}

	show(id: BodyId): void {
		this.current = id;
		const { element } = this;
		const body = bodyOf(id);
		const report = REPORTS[id];
		element.empty();
		element.show();

		const bar = element.createDiv({ cls: 'cosmos-report-bar' });
		const button = (icon: string, label: string, run: () => void): void => {
			const item = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': label } });
			setIcon(item, icon);
			item.addEventListener('click', run);
		};
		button('arrow-left', 'Previous body', () => this.step(-1));
		button('arrow-right', 'Next body', () => this.step(1));
		const tabs = bar.createDiv({ cls: 'cosmos-report-tabs' });
		button('x', 'Close report', () => this.events.close());

		const page = element.createDiv({ cls: 'cosmos-report-page' });
		const host = body.parent && body.class === 'moon' ? bodyOf(body.parent) : null;
		page.createDiv({ cls: 'cosmos-report-kind', text: host ? `Moon of ${host.id === 'earth' ? 'Earth' : host.name}` : CLASS_NAMES[body.class] });
		page.createEl('h2', { text: body.id === 'moon' ? 'The Moon' : body.id === 'sun' ? 'The Sun' : body.name });
		page.createEl('p', { cls: 'cosmos-report-tagline', text: report.tagline });

		const section = (name: string): HTMLElement => {
			const part = page.createEl('section');
			part.createEl('h3', { text: name });
			tabs.createEl('button', { cls: 'cosmos-report-tab', text: name }).addEventListener('click', () => part.scrollIntoView({ behavior: 'smooth', block: 'start' }));
			return part;
		};
		const table = (parent: HTMLElement, rows: [string, string | null][]): void => {
			const list = parent.createEl('dl', { cls: 'cosmos-facts' });
			for (const [name, value] of rows) {
				if (!value) continue;
				list.createEl('dt', { text: name });
				list.createEl('dd', { text: value });
			}
		};

		const size = section('Size');
		this.comparison(size, body);
		table(size, [
			['Diameter', body.axes && body.radius < 20 ? `${body.axes.map((axis) => number(axis * body.radius * 2, 1)).join(' × ')} km` : `${number(body.radius * 2)} km`],
			['Mass', `${mass(body.mass)}${id === 'earth' ? '' : `, ${short(body.mass / EARTH.mass)} Earths`}`],
			['Gravity', `${number(body.gravity, body.gravity < 0.1 ? 4 : 2)} m/s²${id === 'earth' ? '' : `, ${short(body.gravity / EARTH.gravity)} g`}`],
			['Density', `${number(body.mass / ((4 / 3) * Math.PI * (body.radius * 1e3) ** 3) / 1000, 2)} g/cm³`],
			['Escape velocity', `${short(Math.sqrt((2 * G * body.mass) / (body.radius * 1e3)) / 1000)} km/s`],
			['Weight of 70 kg', id === 'sun' || id === 'earth' ? null : `Feels like ${number((70 * body.gravity) / EARTH.gravity, body.gravity < 0.1 ? 2 : 1)} kg on Earth`],
		]);

		const orbit = section('Orbit');
		if (body.orbit) this.distanceBar(orbit, body);
		const days = this.events.days();
		const own = positionOf(body, days);
		const around = host ? positionOf(host, days) : [0, 0, 0];
		const place = own.map((v, i) => v + (around[i] as number));
		const fromSun = Math.hypot(...place);
		const earth = positionOf(EARTH, days);
		const fromEarth = Math.hypot(...place.map((v, i) => v - (earth[i] as number)));
		const a = body.orbit ? body.orbit.a * AU : (body.moonOrbit?.a ?? 0);
		const period = orbitDays(body);
		const noon = solarDay(body);
		table(orbit, [
			[host ? `Distance from ${host.name}` : 'Distance from the Sun', a ? `${distance(a)}${body.orbit ? `, ${number(body.orbit.a, 2)} AU` : ''}` : null],
			[host ? 'Distance from the Sun' : '', host?.orbit ? `${number(host.orbit.a, 2)} AU, together with ${host.name}` : null],
			['One orbit', period ? `${year(period)}${period < 0 ? ', against the rotation of its planet’s orbit' : ''}` : null],
			['Orbital speed', a ? `${number((2 * Math.PI * a) / (Math.abs(period) * 86400), 2)} km/s` : null],
			['One rotation', `${duration(body.rotation)}${body.rotation < 0 ? ', backwards' : ''}${body.class === 'moon' ? ', the same as its orbit' : ''}`],
			['Noon to noon', noon ? duration(noon) : null],
			['Eccentricity', body.orbit ? number(body.orbit.e, 4) : body.moonOrbit ? number(body.moonOrbit.e, 4) : null],
			['Known moons', report.moons === undefined ? null : report.moons === 0 ? 'None' : number(report.moons)],
			['Now, from the Sun', id === 'sun' ? null : `${number(fromSun / AU, 3)} AU. Light takes ${lightTime(fromSun)}`],
			['Now, from Earth', id === 'earth' ? null : fromEarth < 1e7 ? distance(Math.round(fromEarth / 100) * 100) : `${number(fromEarth / AU, 3)} AU. Light takes ${lightTime(fromEarth)}`],
		].filter(([name]) => name) as [string, string | null][]);

		const inside = section(id === 'sun' ? 'Structure' : 'Surface');
		table(inside, [['Temperature', report.temperature]]);
		for (const [name, text] of [['Composition', report.madeOf], [id === 'sun' ? 'Photosphere' : 'Surface', report.surface], ['Atmosphere', report.atmosphere]] as const) {
			inside.createEl('h4', { text: name });
			inside.createEl('p', { text });
		}

		const history = section('Discoveries');
		const line = history.createEl('ol', { cls: 'cosmos-report-history' });
		for (const [when, what] of report.discoveries) {
			const item = line.createEl('li');
			item.createSpan({ cls: 'cosmos-report-when', text: when });
			item.createSpan({ text: what });
		}

		const extra = section('Did you know');
		const facts = extra.createEl('ul');
		for (const fact of report.facts) facts.createEl('li', { text: fact });

		const family = id === 'sun' ? [] : host ? [host, ...moonsOf(host.id).filter((moon) => moon.id !== id)] : moonsOf(id);
		if (family.length > 0) {
			const others = page.createDiv({ cls: 'cosmos-report-family' });
			for (const other of family) others.createEl('button', { text: other.name }).addEventListener('click', () => this.events.go(other.id));
		}
		page.createEl('p', { cls: 'cosmos-report-about', text: `About this globe: ${report.about} Figures: NASA planetary fact sheets and JPL orbital elements.` });
		page.scrollTop = 0;
		element.focus({ preventScroll: true });
	}

	/** Two discs drawn to the same scale. */
	private comparison(parent: HTMLElement, body: RealBody): void {
		const other = body.id === 'earth' ? bodyOf('moon') : body.id === 'moon' || body.radius > 300 ? EARTH : bodyOf('moon');
		const largest = Math.max(body.radius, other.radius);
		const row = parent.createDiv({ cls: 'cosmos-report-scale', attr: { role: 'img', 'aria-label': `Size of ${body.name} compared with ${other.name}` } });
		for (const item of [body, other]) {
			const cell = row.createDiv({ cls: 'cosmos-report-disc' });
			const share = item.radius / largest;
			const disc = cell.createDiv({ cls: 'cosmos-report-ball' });
			disc.toggleClass('is-self', item === body);
			disc.style.width = disc.style.height = `${Math.max(1.5, share * 92)}px`;
			cell.createDiv({ text: item.name });
		}
	}

	/** The whole Solar System on one line, at true scale. */
	private distanceBar(parent: HTMLElement, body: RealBody): void {
		const planets = BODY_IDS.map(bodyOf).filter((item) => item.orbit);
		const far = Math.max(...planets.map((item) => item.orbit?.a ?? 0));
		const bar = parent.createDiv({ cls: 'cosmos-report-distance', attr: { role: 'img', 'aria-label': 'Distances of the planets from the Sun, to scale' } });
		bar.createDiv({ cls: 'cosmos-report-sun' });
		for (const item of planets) {
			const tick = bar.createDiv({ cls: 'cosmos-report-tick' });
			tick.style.left = `${((item.orbit?.a ?? 0) / far) * 100}%`;
			if (item !== body) continue;
			tick.addClass('is-self');
			tick.createSpan({ text: item.name });
		}
	}
}
