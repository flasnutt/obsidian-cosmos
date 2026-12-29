import type { SearchController, SearchResult } from '../navigation/SearchController';
import type { CosmosNode } from '../types';

/** Search field with results; arrow keys and Enter work as in the quick switcher. */
export class SearchPanel {
	private readonly element: HTMLElement;
	private readonly input: HTMLInputElement;
	private readonly list: HTMLElement;
	private results: SearchResult[] = [];
	private selected = 0;

	constructor(
		parent: HTMLElement,
		private readonly controller: SearchController,
		private readonly choose: (node: CosmosNode) => void,
		private readonly closed: () => void,
	) {
		this.element = parent.createDiv({ cls: 'cosmos-panel cosmos-search' });
		this.input = this.element.createEl('input', { type: 'text', placeholder: 'Find a note, folder, planet or star', attr: { 'aria-label': 'Search the universe', spellcheck: 'false' } });
		this.list = this.element.createDiv({ cls: 'cosmos-search-results', attr: { role: 'listbox' } });
		this.input.addEventListener('input', () => this.refresh());
		this.input.addEventListener('keydown', (event) => this.key(event));
		this.element.hide();
	}

	get open(): boolean {
		return this.element.isShown();
	}

	show(): void {
		this.element.show();
		this.input.value = '';
		this.refresh();
		this.input.focus();
	}

	hide(): void {
		if (!this.open) return;
		this.element.hide();
		this.closed();
	}

	private refresh(): void {
		this.results = this.controller.search(this.input.value);
		this.selected = 0;
		this.list.empty();
		if (this.results.length === 0 && this.input.value.trim()) this.list.createDiv({ cls: 'cosmos-search-empty', text: 'Nothing in this universe has that name.' });
		this.results.forEach((result, i) => {
			const row = this.list.createDiv({ cls: 'cosmos-search-row', attr: { role: 'option' } });
			row.createDiv({ cls: 'cosmos-search-title', text: result.title });
			row.createDiv({ cls: 'cosmos-search-detail', text: result.detail });
			row.addEventListener('click', () => this.pick(i));
			row.addEventListener('pointermove', () => this.select(i));
		});
		this.select(0);
	}

	private select(index: number): void {
		this.selected = index;
		Array.from(this.list.children).forEach((row, i) => {
			row.toggleClass('is-selected', i === index);
			row.setAttribute('aria-selected', String(i === index));
		});
	}

	private pick(index: number): void {
		const result = this.results[index];
		if (!result) return;
		this.hide();
		this.choose(result.node);
	}

	private key(event: KeyboardEvent): void {
		event.stopPropagation();
		if (event.key === 'Escape') this.hide();
		else if (event.key === 'Enter') this.pick(this.selected);
		else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const count = this.results.length;
			if (count === 0) return;
			this.select((this.selected + (event.key === 'ArrowDown' ? 1 : count - 1)) % count);
			this.list.children[this.selected]?.scrollIntoView({ block: 'nearest' });
		}
	}
}
