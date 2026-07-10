// Cross-platform alert helper — works on web where Alert.alert is a no-op
import { Alert, Platform } from 'react-native';

export function platformAlert(title: string, message?: string, buttons?: Array<{ text: string; onPress?: () => void; style?: 'default' | 'cancel' | 'destructive' }>) {
  if (Platform.OS === 'web') {
    const result = window.alert(`${title}${message ? '\n' + message : ''}`);
    if (buttons && buttons.length > 0) {
      const primary = buttons.find(b => b.style !== 'cancel');
      if (primary?.onPress) primary.onPress();
    }
    return;
  }
  Alert.alert(title, message, buttons);
}
