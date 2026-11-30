// Types only. Metro resolves `./CoupleWidgetLayout` to CoupleWidgetLayout.ios.tsx / .android.tsx per platform.
// Do NOT add a CoupleWidgetLayout.ts/.tsx here: Metro prefers it over the platform files, which shipped the
// SwiftUI layout to Android ("Property 'VStack' doesn't exist" on the home-screen widget).
import type { WidgetEnvironment } from 'expo-widgets';
import type { CoupleWidgetProps } from './CoupleWidget';
import type { ReactElement } from 'react';
export declare function CoupleWidgetLayout(props: CoupleWidgetProps, env: WidgetEnvironment): ReactElement;
