// =============================================================
// GlobitiFib · components/Icon.tsx
// Íconos de trazo fino de la identidad GlobitiFib, dibujados con
// react-native-svg (sin librerías de íconos de terceros). Son decorativos:
// el texto que los acompaña es el que lee el lector de pantalla.
// =============================================================

import type { ColorValue } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconName =
  | 'transfer' | 'down' | 'up' | 'qr' | 'list' | 'bell' | 'chevron' | 'back' | 'bank' | 'bolt'
  | 'user' | 'globe' | 'doc' | 'chat' | 'dollar' | 'card' | 'eye' | 'eyeOff' | 'home' | 'loans'
  | 'arrow' | 'key' | 'phone' | 'mail' | 'id' | 'at' | 'star' | 'plus' | 'shield' | 'lock'
  | 'access' | 'clock' | 'check' | 'logout' | 'receipt' | 'trash' | 'alert' | 'unlock';

type Props = { name: IconName; color?: ColorValue; size?: number; strokeWidth?: number };

export default function Icon({ name, color = '#0B1A2C', size = 22, strokeWidth = 1.9 }: Props) {
  const p = { stroke: color, strokeWidth, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessible={false} importantForAccessibility="no">
      {name === 'transfer' ? <Path {...p} d="M5 8h13l-3.5-3.5M19 16H6l3.5 3.5" /> : null}
      {name === 'down' ? <Path {...p} d="M12 4.5v15M6 13.5l6 6 6-6" /> : null}
      {name === 'up' ? <Path {...p} d="M12 19.5v-15M6 10.5l6-6 6 6" /> : null}
      {name === 'arrow' ? <Path {...p} d="M7 17 17 7M8.5 7H17v8.5" /> : null}
      {name === 'qr' ? (
        <>
          <Rect {...p} x={4} y={4} width={6} height={6} rx={1.2} />
          <Rect {...p} x={14} y={4} width={6} height={6} rx={1.2} />
          <Rect {...p} x={4} y={14} width={6} height={6} rx={1.2} />
          <Path {...p} d="M14 14h2.5v2.5M20 14v.01M14 20h.01M17.5 20H20v-3" />
        </>
      ) : null}
      {name === 'list' ? <Path {...p} d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" /> : null}
      {name === 'bell' ? <Path {...p} d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 20.5h4" /> : null}
      {name === 'chevron' ? <Path {...p} d="m9.5 6 6 6-6 6" /> : null}
      {name === 'back' ? <Path {...p} d="m14.5 6-6 6 6 6" /> : null}
      {name === 'bank' ? <Path {...p} d="M3.5 9.5 12 4.5l8.5 5M5.5 10v7M9.8 10v7M14.2 10v7M18.5 10v7M3.5 20h17" /> : null}
      {name === 'bolt' ? <Path {...p} d="M13 3 5.5 13.5H12L11 21l7.5-10.5H12z" /> : null}
      {name === 'user' ? (
        <>
          <Circle {...p} cx={12} cy={8} r={3.8} />
          <Path {...p} d="M4.8 20c.9-3.6 3.7-5.6 7.2-5.6s6.3 2 7.2 5.6" />
        </>
      ) : null}
      {name === 'globe' ? (
        <>
          <Circle {...p} cx={12} cy={12} r={8.5} />
          <Path {...p} d="M3.5 12h17M12 3.5c2.4 2.4 3.4 5.3 3.4 8.5s-1 6.1-3.4 8.5c-2.4-2.4-3.4-5.3-3.4-8.5s1-6.1 3.4-8.5z" />
        </>
      ) : null}
      {name === 'doc' ? <Path {...p} d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20zM14 3.5v4h4M9.5 12.5h5M9.5 16h5" /> : null}
      {name === 'chat' ? <Path {...p} d="M4.5 5.5h15v10h-9l-4 3.5v-3.5h-2z" /> : null}
      {name === 'dollar' ? (
        <>
          <Circle {...p} cx={12} cy={12} r={8.5} />
          <Path {...p} d="M12 6.8v10.4M14.6 9.2c-.3-1-1.3-1.6-2.6-1.6-1.5 0-2.6.8-2.6 2s1.1 1.6 2.6 2 2.7.8 2.7 2.1-1.2 2-2.7 2c-1.4 0-2.4-.6-2.8-1.7" />
        </>
      ) : null}
      {name === 'card' ? (
        <>
          <Rect {...p} x={3} y={5.5} width={18} height={13} rx={2.5} />
          <Path {...p} d="M3 10h18" />
        </>
      ) : null}
      {name === 'eye' ? (
        <>
          <Path {...p} d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
          <Circle {...p} cx={12} cy={12} r={2.8} />
        </>
      ) : null}
      {name === 'eyeOff' ? <Path {...p} d="M4 4l16 16M9.9 6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.8 3.6M6.4 7.3C3.9 9 2.5 12 2.5 12S6 18.5 12 18.5c1.4 0 2.6-.3 3.7-.8M10 10.1a2.8 2.8 0 0 0 3.9 3.9" /> : null}
      {name === 'home' ? <Path {...p} d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" /> : null}
      {name === 'loans' ? (
        <>
          <Circle {...p} cx={9.5} cy={9.5} r={5.5} />
          <Circle {...p} cx={15} cy={15} r={5.5} />
        </>
      ) : null}
      {name === 'key' ? (
        <>
          <Circle {...p} cx={8} cy={15} r={4} />
          <Path {...p} d="M10.8 12.2 19 4M16 7l2.5 2.5M14 9l2 2" />
        </>
      ) : null}
      {name === 'phone' ? (
        <>
          <Rect {...p} x={7} y={3} width={10} height={18} rx={2.2} />
          <Path {...p} d="M11 17.5h2" />
        </>
      ) : null}
      {name === 'mail' ? (
        <>
          <Rect {...p} x={3.5} y={5.5} width={17} height={13} rx={2} />
          <Path {...p} d="m4 6.5 8 6 8-6" />
        </>
      ) : null}
      {name === 'id' ? (
        <>
          <Rect {...p} x={3} y={5.5} width={18} height={13} rx={2} />
          <Circle {...p} cx={8.5} cy={11} r={1.8} />
          <Path {...p} d="M5.8 15.5c.5-1.3 1.5-2 2.7-2s2.2.7 2.7 2M14 10h4M14 13.5h3" />
        </>
      ) : null}
      {name === 'at' ? (
        <>
          <Circle {...p} cx={12} cy={12} r={3.5} />
          <Path {...p} d="M15.5 12v1.5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.4 6.8" />
        </>
      ) : null}
      {name === 'star' ? <Path {...p} d="m12 4 2.4 5 5.4.7-4 3.7 1 5.4L12 16.2 7.2 18.8l1-5.4-4-3.7 5.4-.7z" /> : null}
      {name === 'plus' ? <Path {...p} d="M12 5v14M5 12h14" /> : null}
      {name === 'shield' ? <Path {...p} d="M12 3.5 5 6v5.5c0 4.3 3 7.6 7 9 4-1.4 7-4.7 7-9V6zM9 12l2.2 2.2L15.5 10" /> : null}
      {name === 'lock' ? (
        <>
          <Rect {...p} x={5} y={10.5} width={14} height={10} rx={2} />
          <Path {...p} d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
        </>
      ) : null}
      {name === 'access' ? (
        <>
          <Circle {...p} cx={12} cy={5} r={1.8} />
          <Path {...p} d="M5 8.5c2.3.7 4.6 1 7 1s4.7-.3 7-1M12 9.5V14m0 0-3 6.5M12 14l3 6.5" />
        </>
      ) : null}
      {name === 'clock' ? (
        <>
          <Circle {...p} cx={12} cy={12} r={8.5} />
          <Path {...p} d="M12 7.5V12l3 2" />
        </>
      ) : null}
      {name === 'trash' ? <Path {...p} d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10.5 11v5.5M13.5 11v5.5" /> : null}
      {name === 'alert' ? <Path {...p} d="M12 4 2.8 19.5h18.4zM12 10v4.5M12 17.2v.1" /> : null}
      {name === 'unlock' ? (
        <>
          <Rect {...p} x={5} y={10.5} width={14} height={10} rx={2} />
          <Path {...p} d="M8 10.5V8a4 4 0 0 1 7.7-1.5" />
        </>
      ) : null}
      {name === 'trash' ? <Path {...p} d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10.5 11v5.5M13.5 11v5.5" /> : null}
      {name === 'alert' ? <Path {...p} d="M12 4 2.8 19.5h18.4zM12 10v4.5M12 17.2v.1" /> : null}
      {name === 'unlock' ? (
        <>
          <Rect {...p} x={5} y={10.5} width={14} height={10} rx={2} />
          <Path {...p} d="M8 10.5V8a4 4 0 0 1 7.7-1.5" />
        </>
      ) : null}
      {name === 'trash' ? <Path {...p} d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10.5 11v5.5M13.5 11v5.5" /> : null}
      {name === 'alert' ? <Path {...p} d="M12 4 2.8 19.5h18.4zM12 10v4.5M12 17.2v.1" /> : null}
      {name === 'unlock' ? (
        <>
          <Rect {...p} x={5} y={10.5} width={14} height={10} rx={2} />
          <Path {...p} d="M8 10.5V8a4 4 0 0 1 7.7-1.5" />
        </>
      ) : null}
      {name === 'check' ? <Path {...p} d="m5 12.5 4.5 4.5L19 7.5" /> : null}
      {name === 'logout' ? <Path {...p} d="M14 4.5H6.5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1H14M10.5 12H20m0 0-3.5-3.5M20 12l-3.5 3.5" /> : null}
      {name === 'receipt' ? <Path {...p} d="M6 3.5h12v17l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3-2 1.3zM9 8h6M9 11.5h6M9 15h3.5" /> : null}
    </Svg>
  );
}
