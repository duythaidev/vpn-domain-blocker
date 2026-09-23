/// <reference types="nativewind/types" />

// Khai báo để TypeScript hiểu prop `className` trên component React Native
// (NativeWind bổ sung prop này ở runtime, nhưng types cần khai báo thủ công).
//
// Khai báo cho `*.css` nằm ở `types/globals.d.ts` — xem giải thích trong file đó
// (file này là "module" nên không thể chứa khai báo module mới).
import 'react-native';

declare module 'react-native' {
  interface ViewProps {
    className?: string;
  }
  interface TextProps {
    className?: string;
  }
  interface ImageProps {
    className?: string;
  }
  interface ScrollViewProps {
    className?: string;
    contentContainerClassName?: string;
  }
  interface TextInputProps {
    className?: string;
    placeholderClassName?: string;
  }
  interface PressableProps {
    className?: string;
  }
  interface FlatListProps<ItemT> {
    className?: string;
    contentContainerClassName?: string;
  }
  interface SwitchProps {
    className?: string;
  }
}
