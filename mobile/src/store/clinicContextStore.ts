import { create } from 'zustand';

import { setActiveClinicId } from '../api';

/**
 * The clinic a staff member is working in. Null means "all my clinics".
 * Held in memory (it is only an id) and mirrored into the API client, which
 * sends it as X-Clinic-Id so the server applies only that membership.
 */
type ClinicContextState = {
  clinicId: number | null;
  setClinicId: (id: number | null) => void;
};

export const useClinicContextStore = create<ClinicContextState>()((set) => ({
  clinicId: null,
  setClinicId: (clinicId) => {
    setActiveClinicId(clinicId);
    set({ clinicId });
  },
}));

/** Forget the clinic choice (on sign-out). */
export const resetClinicContext = () => useClinicContextStore.getState().setClinicId(null);
