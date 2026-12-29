import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type UserExperience = 'general' | 'developer';
export type Density = 'compact' | 'comfortable';
export type DesignVariant = 'design1' | 'design2' | 'design3';
export const DEFAULT_LOCAL_WORKSPACE_NAME = 'Local user';
const LEGACY_LOCAL_WORKSPACE_NAME = 'Local Workspace';
export type LocalWorkspaceAvatarColor =
  | 'blue'
  | 'emerald'
  | 'violet'
  | 'amber'
  | 'rose'
  | 'cyan'
  | 'indigo'
  | 'teal';

interface SettingsState {
  developerMode: boolean;
  userExperience: UserExperience;
  designVariant: DesignVariant;
  density: Density;
  reducedMotion: boolean;
  localWorkspaceName: string;
  localWorkspaceAvatarColor: LocalWorkspaceAvatarColor;

  setDeveloperMode: (enabled: boolean) => void;
  toggleDeveloperMode: () => void;
  setUserExperience: (experience: UserExperience) => void;
  setDesignVariant: (designVariant: DesignVariant) => void;
  setDensity: (density: Density) => void;
  setReducedMotion: (reducedMotion: boolean) => void;
  setLocalWorkspaceName: (name: string) => void;
  setLocalWorkspaceAvatarColor: (color: LocalWorkspaceAvatarColor) => void;
}

export function resolveLocalWorkspaceName(name: string | null | undefined): string {
  const normalized = name?.trim();
  if (!normalized || normalized === LEGACY_LOCAL_WORKSPACE_NAME)
    return DEFAULT_LOCAL_WORKSPACE_NAME;
  return normalized;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      developerMode: false,
      userExperience: 'general',
      designVariant: 'design1',
      density: 'comfortable',
      reducedMotion: false,
      localWorkspaceName: DEFAULT_LOCAL_WORKSPACE_NAME,
      localWorkspaceAvatarColor: 'blue',

      setDeveloperMode: (enabled) => set({ developerMode: enabled }),
      toggleDeveloperMode: () =>
        set((state) => ({
          developerMode: !state.developerMode,
        })),
      setUserExperience: (experience) =>
        set({ userExperience: experience, developerMode: experience === 'developer' }),
      setDesignVariant: (designVariant) => set({ designVariant }),
      setDensity: (density) => set({ density }),
      setReducedMotion: (reducedMotion) => set({ reducedMotion }),
      setLocalWorkspaceName: (name) => set({ localWorkspaceName: name }),
      setLocalWorkspaceAvatarColor: (color) => set({ localWorkspaceAvatarColor: color }),
    }),
    {
      name: 't3x-settings',
      partialize: (state) => ({
        developerMode: state.developerMode,
        userExperience: state.userExperience,
        localWorkspaceName: state.localWorkspaceName,
        localWorkspaceAvatarColor: state.localWorkspaceAvatarColor,
      }),
      merge: (persisted, current) => {
        const merged = { ...current, ...(persisted as Partial<SettingsState>) };
        // Everyone gets one look. A browser may still hold a choice from when there were more.
        merged.designVariant = current.designVariant;
        merged.density = current.density;
        merged.reducedMotion = current.reducedMotion;
        // Fix desync: derive developerMode from userExperience
        if (merged.userExperience === 'developer' && !merged.developerMode) {
          merged.developerMode = true;
        }
        merged.localWorkspaceName = resolveLocalWorkspaceName(merged.localWorkspaceName);
        return merged;
      },
    }
  )
);
