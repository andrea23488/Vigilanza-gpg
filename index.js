import { registerRootComponent } from 'expo';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeEffectsProvider } from './ThemeEffects';
import App from './App';
import { GiochiOnlineProvider } from './games/useGiochiOnline';
import { PopupColleghiProvider } from './PopupColleghi';

function Root() {
  return (
    <SafeAreaProvider>
      <ThemeEffectsProvider><PopupColleghiProvider><GiochiOnlineProvider><App /></GiochiOnlineProvider></PopupColleghiProvider></ThemeEffectsProvider>
    </SafeAreaProvider>
  );
}

registerRootComponent(Root);
