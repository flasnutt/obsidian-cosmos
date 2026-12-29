export const ROOT = '/';

export function parentPath(path: string): string {
	const cut = path.lastIndexOf('/');
	return cut <= 0 ? ROOT : path.slice(0, cut);
}

export const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

export const isInside = (path: string, folder: string): boolean =>
	folder === ROOT || path === folder || path.startsWith(folder + '/');

export function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const formatDate = (ms: number): string =>
	new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

export const plural = (count: number, one: string, many = one + 's'): string =>
	`${count.toLocaleString()} ${count === 1 ? one : many}`;

/** Lets the interface breathe during long loops. */
export const yieldToUi = (): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, 0));
