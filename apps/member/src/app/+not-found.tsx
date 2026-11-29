import { Redirect } from 'expo-router';

/**
 * An address the app does not have leads to the home screen. Without this
 * file the router would show its own built-in page, whose wording does not
 * come from the message catalogue.
 */
export default function NotFound() {
  return <Redirect href="/" />;
}
