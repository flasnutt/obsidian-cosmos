import { Box3, Sphere, type Vector3 } from 'three';
import type { CosmosNode, SceneNode } from '../../types';
import type { Frame, Layers } from '../Renderer';

/** Something in a scene that stands for part of the vault and can be pointed at. */
export interface BodyView {
	node: CosmosNode;
	position: Vector3;
	radius: number;
	/** Larger numbers win when labels compete for space. */
	weight: number;
}

/** One scale of the universe: the inside of a system, a galaxy, a universe or the multiverse. */
export interface CosmosScene {
	readonly layers: Layers;
	readonly node: SceneNode;
	/** What the camera turns around when nothing is selected. */
	readonly centre: Vector3;
	/** Draw relative to the camera's target, for scenes too large for the precision of the GPU. */
	readonly floating?: boolean;
	/** Radius that contains everything of interest. */
	readonly radius: number;
	/** Distance from which the whole scene is seen well. */
	readonly homeDistance: number;
	/** Closest useful distance to the centre. */
	readonly closest: number;
	/** Number of objects drawn in the last frame. */
	readonly drawn: number;
	/** Applies a new version of the same node; differences appear gradually. */
	sync(node: SceneNode): void;
	update(frame: Frame): void;
	bodies(): Iterable<BodyView>;
	find(id: string): BodyView | undefined;
	dispose(): void;
}

/** Writes the middle of a group of spheres to `centre` and returns the radius that contains them all. */
export function enclose(items: { position: Vector3; radius: number }[], centre: Vector3): number {
	const box = new Box3();
	for (const { position, radius } of items) {
		box.expandByPoint(position.clone().addScalar(radius));
		box.expandByPoint(position.clone().addScalar(-radius));
	}
	if (box.isEmpty()) return 1;
	const { center } = box.getBoundingSphere(new Sphere());
	centre.copy(center);
	return Math.max(...items.map(({ position, radius }) => position.distanceTo(center) + radius));
}
