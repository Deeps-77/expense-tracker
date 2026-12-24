import createIconSet from '@expo/vector-icons/build/createIconSet';

import font from '../../assets/fonts/Ionicons.ttf';
import glyphMap from './ionicons.glyphmap';

// Uses a subset of the Ionicons font containing only the icons the app renders.
const Ionicons = createIconSet(glyphMap, 'ionicons', font);

export type { IoniconsName } from './ionicons.glyphmap';
export default Ionicons;
