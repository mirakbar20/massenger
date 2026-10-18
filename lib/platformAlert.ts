// Cross-platform alert helper — works on web where Alert.alert is a no-op
import { Alert, Platform } from 'react-native';

export function platformAlert(title: string, message?: string, buttons?: Array<{ text: string; onPress?: () => void; style?: 'default' | 'cancel' | 'destructive' }>) {
  if (Platform.OS === 'web') {
    const text = `${title}${message ? '\n' + message : ''}`;
    if (buttons && buttons.length > 0) {
      // `Alert.alert()` cannot represent a destructive confirmation. Use the
      // browser's confirm dialog and invoke the primary action only after an
      // explicit user approval.
      const primary = buttons.find(b => b.style !== 'cancel');
      if (window.confirm(text)) primary?.onPress?.();
    } else {
      window.alert(text);
    }
    return;
  }
  Alert.alert(title, message, buttons);
}
