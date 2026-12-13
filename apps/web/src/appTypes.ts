import type { AuthClientOptionsResponse } from './types';

export type WorkspaceMode = 'tasks' | 'tour';
export interface StatusOption {
  name: string;
  color: string;
}
export type SettingsSectionKey = 'general' | 'statuses' | 'cleanup';

export const languageStorageKey = 'dumptether.language';
export const workspaceStorageKey = 'dumptether.workspace';
export const statusOptionsStorageKey = 'dumptether.statusOptions';
export const sidebarWidthStorageKey = 'dumptether.sidebarWidth';

export const drawerQuery = '(max-width: 1100px)';
export const minSidebarWidth = 232;
export const maxSidebarWidth = 440;

export const defaultAuthOptions: AuthClientOptionsResponse = {
  requiresAuthentication: true,
  guestSessionsEnabled: true,
  developmentLoginEnabled: false,
  localDesktopLoginEnabled: false,
  emailConfirmationEnabled: false,
  passwordRecoveryEnabled: false,
  accountDeletionEnabled: false,
  signupMode: 'Open',
  oAuthProviders: [],
  legal: {
    acceptanceRequired: false,
    termsVersion: '',
    privacyNoticeVersion: '',
    operatorName: '',
    privacyContactEmail: '',
  },
};

export type ConnectionStatus = 'checking' | 'online' | 'offline';
export type ToastTone = 'info' | 'warning' | 'error';

export interface ToastMessage {
  id: number;
  tone: ToastTone;
  message: string;
}
