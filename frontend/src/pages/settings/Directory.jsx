// Settings › Sign-in & email › Directory (CS): Active Directory / LDAP
// sign-in, syncing contacts from it, and confirming people by their Windows
// sign-in, on one page. They share one connection. Owner only: the route guards it, the server refuses others.
import SettingsPage from '../../components/settings/SettingsPage';
import LdapSection from './LdapSection';
import DirectorySync from './DirectorySync';
import WindowsSignInSection from './WindowsSignInSection';

export default function Directory() {
  return (
    <SettingsPage>
      <LdapSection />
      <DirectorySync embedded />
      <WindowsSignInSection />
    </SettingsPage>
  );
}
