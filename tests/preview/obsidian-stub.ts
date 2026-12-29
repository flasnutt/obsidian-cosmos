/** Just enough of Obsidian for the interface to run in a normal browser page. */
type Info = { cls?: string; text?: string; type?: string; placeholder?: string; href?: string; prepend?: boolean; attr?: Record<string, string> };
const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
const make = (tag: string, info?: Info): HTMLElement => {
	const element = document.createElement(tag);
	if (info?.cls) element.className = info.cls;
	if (info?.text) element.textContent = info.text;
	for (const [name, value] of Object.entries({ ...info?.attr, ...(info?.type && { type: info.type }), ...(info?.placeholder && { placeholder: info.placeholder }) })) element.setAttribute(name, value);
	return element;
};
Object.assign(proto, {
	createEl(this: HTMLElement, tag: string, info?: Info) { const element = make(tag, info); if (info?.prepend) this.prepend(element); else this.append(element); return element; },
	createDiv(this: HTMLElement, info?: Info) { return this.appendChild(make('div', info)); },
	createSpan(this: HTMLElement, info?: Info) { return this.appendChild(make('span', info)); },
	empty(this: HTMLElement) { this.replaceChildren(); },
	setText(this: HTMLElement, text: string) { this.textContent = text; },
	addClass(this: HTMLElement, name: string) { this.classList.add(name); },
	removeClass(this: HTMLElement, name: string) { this.classList.remove(name); },
	toggleClass(this: HTMLElement, name: string, on: boolean) { this.classList.toggle(name, on); },
	show(this: HTMLElement) { this.style.display = ''; },
	hide(this: HTMLElement) { this.style.display = 'none'; },
	toggle(this: HTMLElement, on: boolean) { this.style.display = on ? '' : 'none'; },
	isShown(this: HTMLElement) { return this.style.display !== 'none'; },
});
export const setIcon = (element: HTMLElement, icon: string): void => void (element.textContent = { 'arrow-left': '‹', 'arrow-right': '›', 'zoom-out': '−', search: 'Search', pause: 'Pause', play: 'Play', home: 'Home', settings: 'Settings', x: '×' }[icon] ?? icon);
