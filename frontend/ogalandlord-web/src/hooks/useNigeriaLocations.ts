import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

export interface NigeriaLgaOption {
  id?: string;
  name: string;
}

export interface NigeriaStateOption {
  id?: string;
  code: string;
  name: string;
  capitalCity?: string;
  geopoliticalZone?: string;
  lgas: NigeriaLgaOption[];
}

export interface LookupEntryOption {
  id?: string;
  category: string;
  code: string;
  label: string;
  description?: string | null;
  systemEnumValue?: string | null;
  sortOrder?: number;
}

/**
 * Complete 36 States + FCT fallback directory so every selector across the platform
 * immediately offers all 37 territories even before the API bootstrap resolves,
 * then hydrates with all 774 DB-seeded LGAs and admin-configured lookup items.
 */
const INITIAL_37_STATES: NigeriaStateOption[] = [
  { code: 'AB', name: 'Abia', capitalCity: 'Umuahia', lgas: [{ name: 'Aba North' }, { name: 'Aba South' }, { name: 'Umuahia North' }, { name: 'Umuahia South' }] },
  { code: 'AD', name: 'Adamawa', capitalCity: 'Yola', lgas: [{ name: 'Mubi North' }, { name: 'Yola North' }, { name: 'Yola South' }] },
  { code: 'AK', name: 'Akwa Ibom', capitalCity: 'Uyo', lgas: [{ name: 'Eket' }, { name: 'Ikot Ekpene' }, { name: 'Uyo' }] },
  { code: 'AN', name: 'Anambra', capitalCity: 'Awka', lgas: [{ name: 'Awka South' }, { name: 'Idemili North' }, { name: 'Nnewi North' }, { name: 'Onitsha North' }] },
  { code: 'BA', name: 'Bauchi', capitalCity: 'Bauchi', lgas: [{ name: 'Bauchi' }, { name: 'Katagum' }, { name: 'Toro' }] },
  { code: 'BY', name: 'Bayelsa', capitalCity: 'Yenagoa', lgas: [{ name: 'Brass' }, { name: 'Ogbia' }, { name: 'Yenagoa' }] },
  { code: 'BE', name: 'Benue', capitalCity: 'Makurdi', lgas: [{ name: 'Gboko' }, { name: 'Makurdi' }, { name: 'Oturkpo' }] },
  { code: 'BO', name: 'Borno', capitalCity: 'Maiduguri', lgas: [{ name: 'Biu' }, { name: 'Jere' }, { name: 'Maiduguri' }] },
  { code: 'CR', name: 'Cross River', capitalCity: 'Calabar', lgas: [{ name: 'Calabar Municipal' }, { name: 'Calabar South' }, { name: 'Ikom' }, { name: 'Ogoja' }] },
  { code: 'DE', name: 'Delta', capitalCity: 'Asaba', lgas: [{ name: 'Oshimili South' }, { name: 'Sapele' }, { name: 'Ughelli North' }, { name: 'Uvwie' }, { name: 'Warri South' }] },
  { code: 'EB', name: 'Ebonyi', capitalCity: 'Abakaliki', lgas: [{ name: 'Abakaliki' }, { name: 'Afikpo North' }, { name: 'Ebonyi' }] },
  { code: 'ED', name: 'Edo', capitalCity: 'Benin City', lgas: [{ name: 'Egor' }, { name: 'Etsako West' }, { name: 'Ikpoba-Okha' }, { name: 'Oredo' }, { name: 'Ovia North-East' }] },
  { code: 'EK', name: 'Ekiti', capitalCity: 'Ado Ekiti', lgas: [{ name: 'Ado Ekiti' }, { name: 'Ikere' }, { name: 'Ikole' }, { name: 'Oye' }] },
  { code: 'EN', name: 'Enugu', capitalCity: 'Enugu', lgas: [{ name: 'Enugu East' }, { name: 'Enugu North' }, { name: 'Enugu South' }, { name: 'Nsukka' }, { name: 'Udi' }] },
  { code: 'FC', name: 'FCT', capitalCity: 'Abuja', lgas: [{ name: 'Abaji' }, { name: 'Abuja Municipal (AMAC)' }, { name: 'Bwari' }, { name: 'Gwagwalada' }, { name: 'Kuje' }, { name: 'Kwali' }] },
  { code: 'GO', name: 'Gombe', capitalCity: 'Gombe', lgas: [{ name: 'Akko' }, { name: 'Gombe' }, { name: 'Yamaltu/Deba' }] },
  { code: 'IM', name: 'Imo', capitalCity: 'Owerri', lgas: [{ name: 'Mbaitoli' }, { name: 'Okigwe' }, { name: 'Orlu' }, { name: 'Owerri Municipal' }, { name: 'Owerri North' }, { name: 'Owerri West' }] },
  { code: 'JI', name: 'Jigawa', capitalCity: 'Dutse', lgas: [{ name: 'Dutse' }, { name: 'Gumel' }, { name: 'Hadejia' }, { name: 'Kazaure' }] },
  { code: 'KD', name: 'Kaduna', capitalCity: 'Kaduna', lgas: [{ name: 'Chikun' }, { name: 'Igabi' }, { name: 'Kaduna North' }, { name: 'Kaduna South' }, { name: 'Sabon Gari' }, { name: 'Zaria' }] },
  { code: 'KN', name: 'Kano', capitalCity: 'Kano', lgas: [{ name: 'Dala' }, { name: 'Fagge' }, { name: 'Gwale' }, { name: 'Kano Municipal' }, { name: 'Nasarawa' }, { name: 'Tarauni' }, { name: 'Ungogo' }] },
  { code: 'KT', name: 'Katsina', capitalCity: 'Katsina', lgas: [{ name: 'Daura' }, { name: 'Funtua' }, { name: 'Katsina' }] },
  { code: 'KB', name: 'Kebbi', capitalCity: 'Birnin Kebbi', lgas: [{ name: 'Argungu' }, { name: 'Birnin Kebbi' }, { name: 'Yauri' }, { name: 'Zuru' }] },
  { code: 'KO', name: 'Kogi', capitalCity: 'Lokoja', lgas: [{ name: 'Ankpa' }, { name: 'Idah' }, { name: 'Kabba/Bunu' }, { name: 'Lokoja' }, { name: 'Okene' }] },
  { code: 'KW', name: 'Kwara', capitalCity: 'Ilorin', lgas: [{ name: 'Ilorin East' }, { name: 'Ilorin South' }, { name: 'Ilorin West' }, { name: 'Offa' }] },
  {
    code: 'LA',
    name: 'Lagos',
    capitalCity: 'Ikeja',
    lgas: [
      { name: 'Agege' }, { name: 'Ajeromi-Ifelodun' }, { name: 'Alimosho' }, { name: 'Amuwo-Odofin' },
      { name: 'Apapa' }, { name: 'Badagry' }, { name: 'Epe' }, { name: 'Eti-Osa' },
      { name: 'Ibeju-Lekki' }, { name: 'Ifako-Ijaiye' }, { name: 'Ikeja' }, { name: 'Ikorodu' },
      { name: 'Kosofe' }, { name: 'Lagos Island' }, { name: 'Lagos Mainland' }, { name: 'Mushin' },
      { name: 'Ojo' }, { name: 'Oshodi-Isolo' }, { name: 'Shomolu' }, { name: 'Surulere' },
    ],
  },
  { code: 'NA', name: 'Nasarawa', capitalCity: 'Lafia', lgas: [{ name: 'Akwanga' }, { name: 'Karu' }, { name: 'Keffi' }, { name: 'Lafia' }] },
  { code: 'NI', name: 'Niger', capitalCity: 'Minna', lgas: [{ name: 'Bida' }, { name: 'Bosso' }, { name: 'Chanchaga' }, { name: 'Kontagora' }, { name: 'Suleja' }] },
  { code: 'OG', name: 'Ogun', capitalCity: 'Abeokuta', lgas: [{ name: 'Abeokuta North' }, { name: 'Abeokuta South' }, { name: 'Ado-Odo/Ota' }, { name: 'Ifo' }, { name: 'Ijebu Ode' }, { name: 'Obafemi Owode' }, { name: 'Sagamu' }] },
  { code: 'ON', name: 'Ondo', capitalCity: 'Akure', lgas: [{ name: 'Akure North' }, { name: 'Akure South' }, { name: 'Okitipupa' }, { name: 'Ondo West' }, { name: 'Owo' }] },
  { code: 'OS', name: 'Osun', capitalCity: 'Osogbo', lgas: [{ name: 'Ede North' }, { name: 'Ife Central' }, { name: 'Ilesa East' }, { name: 'Olorunda' }, { name: 'Osogbo' }] },
  { code: 'OY', name: 'Oyo', capitalCity: 'Ibadan', lgas: [{ name: 'Akinyele' }, { name: 'Egbeda' }, { name: 'Ibadan North' }, { name: 'Ibadan North-West' }, { name: 'Ibadan South-West' }, { name: 'Ido' }, { name: 'Ogbomosho North' }, { name: 'Oluyole' }, { name: 'Oyo East' }] },
  { code: 'PL', name: 'Plateau', capitalCity: 'Jos', lgas: [{ name: 'Barkin Ladi' }, { name: 'Jos East' }, { name: 'Jos North' }, { name: 'Jos South' }, { name: 'Pankshin' }] },
  { code: 'RV', name: 'Rivers', capitalCity: 'Port Harcourt', lgas: [{ name: 'Bonny' }, { name: 'Eleme' }, { name: 'Ikwerre' }, { name: 'Obio/Akpor' }, { name: 'Okrika' }, { name: 'Oyigbo' }, { name: 'Port Harcourt' }] },
  { code: 'SO', name: 'Sokoto', capitalCity: 'Sokoto', lgas: [{ name: 'Dange Shuni' }, { name: 'Sokoto North' }, { name: 'Sokoto South' }, { name: 'Wamako' }] },
  { code: 'TA', name: 'Taraba', capitalCity: 'Jalingo', lgas: [{ name: 'Bali' }, { name: 'Jalingo' }, { name: 'Takum' }, { name: 'Wukari' }] },
  { code: 'YO', name: 'Yobe', capitalCity: 'Damaturu', lgas: [{ name: 'Bade' }, { name: 'Damaturu' }, { name: 'Nguru' }, { name: 'Potiskum' }] },
  { code: 'ZA', name: 'Zamfara', capitalCity: 'Gusau', lgas: [{ name: 'Bungudu' }, { name: 'Gusau' }, { name: 'Kaura Namoda' }, { name: 'Talata Mafara' }] },
];

let cachedStates: NigeriaStateOption[] | null = null;
let cachedLookups: Record<string, LookupEntryOption[]> | null = null;
let inflightPromise: Promise<void> | null = null;

export function useNigeriaLocations() {
  const [states, setStates] = useState<NigeriaStateOption[]>(cachedStates || INITIAL_37_STATES);
  const [lookups, setLookups] = useState<Record<string, LookupEntryOption[]>>(cachedLookups || {});

  const refreshLookups = async () => {
    try {
      const res = await apiFetch<any>('/lookups/bootstrap');
      if (res && Array.isArray(res.states) && res.states.length > 0) {
        cachedStates = res.states;
        setStates(res.states);
      }
      if (res && res.lookups) {
        cachedLookups = res.lookups;
        setLookups(res.lookups);
      }
    } catch {
      // Keep 37-state initial directory active on offline error
    }
  };

  useEffect(() => {
    if (cachedStates && cachedLookups) {
      setStates(cachedStates);
      setLookups(cachedLookups);
      return;
    }
    if (!inflightPromise) {
      inflightPromise = refreshLookups().finally(() => {
        inflightPromise = null;
      });
    } else {
      inflightPromise.then(() => {
        if (cachedStates) setStates(cachedStates);
        if (cachedLookups) setLookups(cachedLookups);
      });
    }
  }, []);

  const getLgasForState = (stateName?: string | null): NigeriaLgaOption[] => {
    if (!stateName) return [];
    const found = states.find((s) => s.name.toLowerCase() === stateName.trim().toLowerCase());
    return found?.lgas || [];
  };

  return {
    states,
    lookups,
    getLgasForState,
    refreshLookups,
  };
}
