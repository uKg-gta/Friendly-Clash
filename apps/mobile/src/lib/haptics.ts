import * as Haptics from 'expo-haptics';
export async function tapFeedback(): Promise<void> {
  try {
    await Haptics.selectionAsync();
  } catch {
    /* Unsupported haptics must not block actions. */
  }
}
export async function confirmFeedback(): Promise<void> {
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    /* Best effort only. */
  }
}
