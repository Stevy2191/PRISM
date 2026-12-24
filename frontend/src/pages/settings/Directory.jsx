// Settings › Sign-in & email › Directory (CS): Active Directory / LDAP
// sign-in and who can use it, syncing contacts from it, and confirming people by their Windows
// sign-in, on one page. They share one connection. Owner only: the route guards it, the server refuses others.
import SettingsPage from '../../components/settings/SettingsPage';
import LdapSection from './LdapSection';
import DirectoryAccessSection from './DirectoryAccessSection';
import DirectorySync from './DirectorySync';
import WindowsSignInSection from './WindowsSignInSection';

export default function Directory() {
  return (
    <SettingsPage>
      <LdapSection />
      <DirectoryAccessSection />
      <DirectorySync embedded />
      <WindowsSignInSection />
    </SettingsPage>
  );
}
