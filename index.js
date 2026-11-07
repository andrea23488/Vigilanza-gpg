import { registerRootComponent } from 'expo';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeEffectsProvider } from './ThemeEffects';
import App from './App';

function Root() {
  return (
    <SafeAreaProvider>
      <ThemeEffectsProvider><App /></ThemeEffectsProvider>
    </SafeAreaProvider>
  );
}

registerRootComponent(Root);
