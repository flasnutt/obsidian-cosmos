import { clamp } from './MathUtils';

/** Measures frame times and suggests a resolution that keeps movement smooth. */
export class PerformanceMonitor {
	private average = 16;
	private settled = 0;
	/** Resolution factor between 0.5 and 1. */
	scale = 1;

	get fps(): number {
		return 1000 / this.average;
	}

	/** `interval` is the time since the previous frame in milliseconds. */
	sample(interval: number, limit: number, automatic: boolean): void {
		// Long gaps come from hidden tabs or sleep, not from slow drawing.
		if (interval > 400) return;
		this.average += (interval - this.average) * 0.06;
		if (!automatic) {
			this.scale = 1;
			return;
		}
		this.settled += interval;
		if (this.settled < 1500) return;
		const target = 1000 / (limit > 0 ? Math.min(limit, 60) : 60);
		if (this.average > target * 1.45 && this.scale > 0.5) this.change(-0.1);
		else if (this.average < target * 1.12 && this.scale < 1 && this.settled > 8000) this.change(0.1);
	}

	private change(by: number): void {
		this.scale = clamp(Math.round((this.scale + by) * 10) / 10, 0.5, 1);
		this.settled = 0;
	}
}
