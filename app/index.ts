// App entry. DUO-08: background tasks must be defined before expo-router loads, because a headless start
// (silent push while the app is killed) renders no screen, so modules imported only by screens never run.
// Without this, Android logs "No task registered for key expo-task-manager" and the widget never refreshes.
import './src/lib/widgetBackground';
import 'expo-router/entry';
