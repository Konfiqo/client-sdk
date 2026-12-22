// Only the parts of `react-native` that `./content` uses. React Native is a
// peer dependency; its own types apply in an app. `expo-image` is loaded
// with a guarded `require` and typed where it is used.

declare module 'react-native' {
  import type { ComponentType, ReactNode } from 'react';

  type Style = Record<string, unknown>;
  export type StyleProp = Style | false | null | undefined | StyleProp[];

  interface AccessibilityProps {
    accessible?: boolean;
    accessibilityRole?: 'header' | 'link' | 'button' | 'image';
    accessibilityLabel?: string;
  }

  export interface ViewProps extends AccessibilityProps {
    children?: ReactNode;
    style?: StyleProp;
  }

  export interface TextProps extends ViewProps {
    onPress?: () => void;
  }

  export interface PressableProps extends ViewProps {
    onPress?: () => void;
  }

  export interface ImageProps extends AccessibilityProps {
    source: { uri: string };
    style?: StyleProp;
    resizeMode?: 'contain' | 'cover';
  }

  export const View: ComponentType<ViewProps>;
  export const Text: ComponentType<TextProps>;
  export const Pressable: ComponentType<PressableProps>;
  export const Image: ComponentType<ImageProps>;
}
