import { LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, Texture } from 'three';
import ariel from '../../assets/maps/ariel.webp';
import callisto from '../../assets/maps/callisto.webp';
import charon from '../../assets/maps/charon.webp';
import deimos from '../../assets/maps/deimos.webp';
import dione from '../../assets/maps/dione.webp';
import earth from '../../assets/maps/earth.webp';
import enceladus from '../../assets/maps/enceladus.webp';
import europa from '../../assets/maps/europa.webp';
import ganymede from '../../assets/maps/ganymede.webp';
import iapetus from '../../assets/maps/iapetus.webp';
import io from '../../assets/maps/io.webp';
import jupiter from '../../assets/maps/jupiter.webp';
import mars from '../../assets/maps/mars.webp';
import mercury from '../../assets/maps/mercury.webp';
import mimas from '../../assets/maps/mimas.webp';
import miranda from '../../assets/maps/miranda.webp';
import moon from '../../assets/maps/moon.webp';
import moonheight from '../../assets/maps/moonheight.webp';
import neptune from '../../assets/maps/neptune.webp';
import night from '../../assets/maps/night.webp';
import oberon from '../../assets/maps/oberon.webp';
import phobos from '../../assets/maps/phobos.webp';
import pluto from '../../assets/maps/pluto.webp';
import rhea from '../../assets/maps/rhea.webp';
import saturn from '../../assets/maps/saturn.webp';
import tethys from '../../assets/maps/tethys.webp';
import titania from '../../assets/maps/titania.webp';
import triton from '../../assets/maps/triton.webp';
import umbriel from '../../assets/maps/umbriel.webp';
import venus from '../../assets/maps/venus.webp';

/** Maps are part of the plugin file, so nothing is ever downloaded. Each is decoded when first needed. */
const FILES = {
	ariel, callisto, charon, deimos, dione, earth, enceladus, europa, ganymede, iapetus, io, jupiter, mars, mercury, mimas,
	miranda, moon, moonheight, neptune, night, oberon, phobos, pluto, rhea, saturn, tethys, titania, triton, umbriel, venus,
};
export type MapName = keyof typeof FILES;

export async function decodeMap(name: MapName): Promise<Texture> {
	const binary = atob(FILES[name]);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	const image = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }), { imageOrientation: 'flipY', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
	const texture = new Texture(image);
	texture.flipY = false;
	texture.colorSpace = NoColorSpace;
	texture.wrapS = RepeatWrapping;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.magFilter = LinearFilter;
	texture.anisotropy = 8;
	texture.needsUpdate = true;
	texture.addEventListener('dispose', () => image.close());
	return texture;
}
