import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type TextSize = 'standard' | 'large' | 'extraLarge';

export const TEXT_SCALE: Record<TextSize, number> = {
  standard: 1,
  large: 1.15,
  extraLarge: 1.3,
};

export const TEXT_SIZE_LABEL: Record<TextSize, string> = {
  standard: 'Standard',
  large: 'Large',
  extraLarge: 'Extra large',
};

type PreferencesState = {
  textSize: TextSize;
  highContrast: boolean;
  setTextSize: (size: TextSize) => void;
  setHighContrast: (value: boolean) => void;
};

/**
 * Display preferences only. Nothing health-related is stored here, so plain
 * AsyncStorage is appropriate.
 */
export const usePreferences = create<PreferencesState>()(
  persist(
    (set) => ({
      textSize: 'standard',
      highContrast: false,
      setTextSize: (textSize) => set({ textSize }),
      setHighContrast: (highContrast) => set({ highContrast }),
    }),
    {
      name: 'vitabridge-display-preferences',
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);

export const useTextScale = () =>
  usePreferences((state) => TEXT_SCALE[state.textSize]);
