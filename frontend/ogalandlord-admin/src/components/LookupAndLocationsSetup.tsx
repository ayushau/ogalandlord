import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Database,
  Edit3,
  Layers,
  MapPin,
  Plus,
  Power,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { ActionButton } from '@shared-ui/ActionButton';
import { ModalErrorAlert, formatErrorMessage } from '@shared-ui/StatusBanner';
import { WarningConfirmDialog } from '@shared-ui/WarningConfirmDialog';
import { AdminDataTable, Select2Single } from './AdminDataTable';

interface LookupAndLocationsSetupProps {
  adminFetch: <T = any>(path: string, options?: RequestInit) => Promise<T>;
  onBanner: (msg: string) => void;
}

const GEOPOLITICAL_ZONES = [
  'South-West',
  'South-East',
  'South-South',
  'North-Central',
  'North-East',
  'North-West',
];

const FOCUS_STATE_CODES = [
  { code: 'LA', label: 'Lagos State' },
  { code: 'FC', label: 'Abuja (FCT)' },
  { code: 'RV', label: 'Rivers State' },
  { code: 'OY', label: 'Oyo State' },
  { code: 'OG', label: 'Ogun State' },
];

export const LookupAndLocationsSetup: React.FC<LookupAndLocationsSetupProps> = ({
  adminFetch,
  onBanner,
}) => {
  const [activeTab, setActiveTab] = useState<'lookups' | 'neighbourhoods' | 'locations'>('lookups');

  // --- Lookup Tables State ---
  const [categories, setCategories] = useState<any[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [allLookupItems, setAllLookupItems] = useState<any[]>([]);
  const [loadingLookups, setLoadingLookups] = useState<boolean>(false);

  // Add / Edit Lookup Modal
  const [modalError, setModalError] = useState<string | null>(null);
  const [lookupModalOpen, setLookupModalOpen] = useState<boolean>(false);
  const [editingLookup, setEditingLookup] = useState<any | null>(null);
  const [lkCategory, setLkCategory] = useState<string>('PropertyType');
  const [lkLabel, setLkLabel] = useState<string>('');
  const [lkCode, setLkCode] = useState<string>('');
  const [lkDescription, setLkDescription] = useState<string>('');
  const [lkSortOrder, setLkSortOrder] = useState<number>(10);
  const [lkActive, setLkActive] = useState<boolean>(true);

  // --- Nigerian States & Mapped LGAs State ---
  const [states, setStates] = useState<any[]>([]);
  const [allLgas, setAllLgas] = useState<any[]>([]);
  const [totalStatesSeeded, setTotalStatesSeeded] = useState<number>(37);
  const [totalLgasSeeded, setTotalLgasSeeded] = useState<number>(774);
  const [loadingLocations, setLoadingLocations] = useState<boolean>(false);

  // --- State-Mapped House-Hunting Neighbourhoods State ---
  const [allNeighbourhoods, setAllNeighbourhoods] = useState<any[]>([]);
  const [totalNeighbourhoodsSeeded, setTotalNeighbourhoodsSeeded] = useState<number>(0);
  const [loadingNeighbourhoods, setLoadingNeighbourhoods] = useState<boolean>(false);
  const [selectedNbStateId, setSelectedNbStateId] = useState<string>('');

  // Add / Edit / Remove Neighbourhood Modals
  const [nbCreateModalOpen, setNbCreateModalOpen] = useState<boolean>(false);
  const [nbStateId, setNbStateId] = useState<string>('');
  const [nbNamesCsv, setNbNamesCsv] = useState<string>('');
  const [nbCityOrAxis, setNbCityOrAxis] = useState<string>('');
  const [nbSearchAliases, setNbSearchAliases] = useState<string>('');
  const [nbSortOrder, setNbSortOrder] = useState<number>(10);
  const [nbActive, setNbActive] = useState<boolean>(true);

  const [editingNb, setEditingNb] = useState<any | null>(null);
  const [editNbName, setEditNbName] = useState<string>('');
  const [deletingNb, setDeletingNb] = useState<any | null>(null);

  // Add / Edit State Modal
  const [stateModalOpen, setStateModalOpen] = useState<boolean>(false);
  const [editingState, setEditingState] = useState<any | null>(null);
  const [stName, setStName] = useState<string>('');
  const [stCode, setStCode] = useState<string>('');
  const [stCapital, setStCapital] = useState<string>('');
  const [stZone, setStZone] = useState<string>('South-West');
  const [stSortOrder, setStSortOrder] = useState<number>(10);
  const [stActive, setStActive] = useState<boolean>(true);

  // Add / Edit LGA Modal
  const [lgaModalOpen, setLgaModalOpen] = useState<boolean>(false);
  const [editingLga, setEditingLga] = useState<any | null>(null);
  const [lgaStateId, setLgaStateId] = useState<string>('');
  const [lgaName, setLgaName] = useState<string>('');
  const [lgaSortOrder, setLgaSortOrder] = useState<number>(10);
  const [lgaActive, setLgaActive] = useState<boolean>(true);

  const loadLookups = async () => {
    setLoadingLookups(true);
    try {
      const res = await adminFetch<any>('/admin/lookups');
      setCategories(res?.categories || []);
      setAllLookupItems(res?.items || []);
    } catch (err: any) {
      onBanner(err.message || 'Failed to load lookup setup.');
    } finally {
      setLoadingLookups(false);
    }
  };

  const loadLocations = async () => {
    setLoadingLocations(true);
    try {
      const [stRes, lgaRes] = await Promise.all([
        adminFetch<any[]>('/admin/locations/states'),
        adminFetch<any>('/admin/locations/lgas?page=1&pageSize=1000'),
      ]);
      const stList = stRes || [];
      setStates(stList);
      setAllLgas(lgaRes?.items || []);
      setTotalStatesSeeded(lgaRes?.totalStatesSeeded || stList.length || 37);
      setTotalLgasSeeded(lgaRes?.totalLgasSeeded || (lgaRes?.items || []).length || 774);
      if (stList.length > 0) {
        const lagos = stList.find((s: any) => s.name === 'Lagos' || s.code === 'LA') || stList[0];
        if (!lgaStateId) setLgaStateId(lagos.id);
        if (!nbStateId) setNbStateId(lagos.id);
      }
    } catch (err: any) {
      onBanner(err.message || 'Failed to load Nigerian states and mapped LGAs.');
    } finally {
      setLoadingLocations(false);
    }
  };

  const loadNeighbourhoods = async () => {
    setLoadingNeighbourhoods(true);
    try {
      const res = await adminFetch<any>('/admin/locations/neighbourhoods?page=1&pageSize=5000');
      const items = res?.items || [];
      setAllNeighbourhoods(items);
      setTotalNeighbourhoodsSeeded(res?.totalNeighbourhoodsSeeded ?? items.length);
    } catch (err: any) {
      onBanner(err.message || 'Failed to load state-mapped neighbourhoods.');
    } finally {
      setLoadingNeighbourhoods(false);
    }
  };

  useEffect(() => {
    loadLookups();
    loadLocations();
    loadNeighbourhoods();
  }, []);

  const categoryTitleMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of categories) {
      map[c.category] = c.title || c.category;
    }
    return map;
  }, [categories]);

  const visibleLookupItems = useMemo(() => {
    if (!selectedCategory || selectedCategory === 'ALL') {
      return allLookupItems.filter((i) => i.category !== 'HouseHuntingArea');
    }
    return allLookupItems.filter((i) => i.category === selectedCategory);
  }, [allLookupItems, selectedCategory]);

  const visibleNeighbourhoods = useMemo(() => {
    if (!selectedNbStateId) return allNeighbourhoods;
    return allNeighbourhoods.filter((n) => n.stateId === selectedNbStateId);
  }, [allNeighbourhoods, selectedNbStateId]);

  const parsedCsvPreview = useMemo(() => {
    if (!nbNamesCsv.trim()) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const part of nbNamesCsv.split(/[,\n\r;]+/)) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(trimmed);
      }
    }
    return out;
  }, [nbNamesCsv]);

  const activeCategoryMeta = useMemo(() => {
    if (selectedCategory === 'ALL') {
      return {
        category: 'ALL',
        title: 'All System Lookup Tables',
        description:
          'Unified DataTable view across Property Types, Conditions, Apartment Types, Furnishing, Utility Bills, Maintenance Categories, Amenities, and NL Search Tokens.',
      };
    }
    return (
      categories.find((c) => c.category === selectedCategory) || {
        category: selectedCategory,
        title: selectedCategory,
        description: 'Configurable dropdown options across Oga-Landlord',
      }
    );
  }, [categories, selectedCategory]);

  // --- Lookup Handlers ---
  const openCreateLookupModal = () => {
    setModalError(null);
    setEditingLookup(null);
    const defaultCat =
      selectedCategory === 'ALL' || selectedCategory === 'HouseHuntingArea'
        ? 'PropertyType'
        : selectedCategory;
    setLkCategory(defaultCat);
    setLkLabel('');
    setLkCode('');
    setLkDescription('');
    setLkSortOrder(allLookupItems.filter((x) => x.category === defaultCat).length + 1);
    setLkActive(true);
    setLookupModalOpen(true);
  };

  const openEditLookupModal = (item: any) => {
    setModalError(null);
    setEditingLookup(item);
    setLkCategory(item.category);
    setLkLabel(item.label || '');
    setLkCode(item.code || '');
    setLkDescription(item.description || '');
    setLkSortOrder(item.sortOrder ?? 10);
    setLkActive(item.isActive !== false);
    setLookupModalOpen(true);
  };

  const handleSaveLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    try {
      const payload = {
        category: lkCategory,
        label: lkLabel,
        code: lkCode.trim() || null,
        description: lkDescription.trim() || null,
        sortOrder: Number(lkSortOrder),
        isActive: lkActive,
      };

      if (editingLookup) {
        await adminFetch(`/admin/lookups/${editingLookup.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onBanner(`Updated lookup option "${lkLabel}".`);
      } else {
        await adminFetch('/admin/lookups', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onBanner(`Added "${lkLabel}" to ${lkCategory}.`);
      }
      setLookupModalOpen(false);
      await loadLookups();
    } catch (err: any) {
      setModalError(formatErrorMessage(err, 'Unable to save lookup option.'));
    }
  };

  const handleToggleLookup = async (item: any) => {
    try {
      await adminFetch(`/admin/lookups/${item.id}/toggle`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      onBanner(`"${item.label}" is now ${!item.isActive ? 'Active' : 'Disabled'}.`);
      await loadLookups();
    } catch (err: any) {
      onBanner(formatErrorMessage(err, 'Unable to update lookup option status.'));
    }
  };

  // --- State-Mapped Neighbourhood Handlers ---
  const openAddNeighbourhoodModal = (preselectedStateId?: string) => {
    setModalError(null);
    const defaultState =
      preselectedStateId ||
      selectedNbStateId ||
      states.find((s) => s.code === 'LA' || s.name === 'Lagos')?.id ||
      states[0]?.id ||
      '';
    setNbStateId(defaultState);
    setNbNamesCsv('');
    setNbCityOrAxis('');
    setNbSearchAliases('');
    setNbSortOrder(10);
    setNbActive(true);
    setNbCreateModalOpen(true);
  };

  const handleCreateNeighbourhoods = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    if (!nbStateId) {
      setModalError('Please select a parent State before saving.');
      return;
    }
    if (parsedCsvPreview.length === 0) {
      setModalError('Please enter at least one neighbourhood name.');
      return;
    }

    try {
      const res = await adminFetch<any>('/admin/locations/neighbourhoods', {
        method: 'POST',
        body: JSON.stringify({
          stateId: nbStateId,
          namesCsv: nbNamesCsv,
          cityOrAxis: nbCityOrAxis.trim() || null,
          searchAliases: parsedCsvPreview.length === 1 ? nbSearchAliases.trim() || null : null,
          sortOrder: Number(nbSortOrder) || 10,
          isActive: nbActive,
        }),
      });
      const stObj = states.find((s) => s.id === nbStateId);
      const createdCnt = res?.createdCount ?? parsedCsvPreview.length;
      const skippedCnt = res?.skippedCount ?? 0;
      onBanner(
        skippedCnt > 0
          ? `Added ${createdCnt} neighbourhood(s) to ${stObj?.name || 'State'} (${skippedCnt} existing duplicate(s) skipped).`
          : `Added ${createdCnt} neighbourhood(s) to ${stObj?.name || 'State'}.`
      );
      setNbCreateModalOpen(false);
      await Promise.all([loadNeighbourhoods(), loadLocations(), loadLookups()]);
    } catch (err: any) {
      setModalError(formatErrorMessage(err, 'Unable to add neighbourhood(s) to state.'));
    }
  };

  const openEditNeighbourhoodModal = (nb: any) => {
    setModalError(null);
    setEditingNb(nb);
    setNbStateId(nb.stateId);
    setEditNbName(nb.name || '');
    setNbCityOrAxis(nb.cityOrAxis || '');
    setNbSearchAliases(nb.searchAliases || '');
    setNbSortOrder(nb.sortOrder ?? 10);
    setNbActive(nb.isActive !== false);
  };

  const handleUpdateNeighbourhood = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingNb) return;
    setModalError(null);
    try {
      await adminFetch(`/admin/locations/neighbourhoods/${editingNb.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          stateId: nbStateId,
          name: editNbName.trim(),
          cityOrAxis: nbCityOrAxis.trim() || null,
          searchAliases: nbSearchAliases.trim() || null,
          sortOrder: Number(nbSortOrder) || 10,
          isActive: nbActive,
        }),
      });
      onBanner(`Updated neighbourhood "${editNbName.trim()}".`);
      setEditingNb(null);
      await Promise.all([loadNeighbourhoods(), loadLocations(), loadLookups()]);
    } catch (err: any) {
      setModalError(formatErrorMessage(err, 'Unable to update neighbourhood.'));
    }
  };

  const handleConfirmDeleteNeighbourhood = async () => {
    if (!deletingNb) return;
    try {
      await adminFetch(`/admin/locations/neighbourhoods/${deletingNb.id}`, {
        method: 'DELETE',
      });
      onBanner(`Removed neighbourhood "${deletingNb.name}" from ${deletingNb.stateName}.`);
      setDeletingNb(null);
      await Promise.all([loadNeighbourhoods(), loadLocations(), loadLookups()]);
    } catch (err: any) {
      onBanner(formatErrorMessage(err, 'Unable to remove neighbourhood from state.'));
    }
  };

  const handleToggleNeighbourhood = async (nb: any) => {
    try {
      await adminFetch(`/admin/locations/neighbourhoods/${nb.id}/toggle`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !nb.isActive }),
      });
      onBanner(
        `Neighbourhood "${nb.name}" (${nb.stateName}) ${!nb.isActive ? 'enabled' : 'disabled'}.`
      );
      await Promise.all([loadNeighbourhoods(), loadLocations(), loadLookups()]);
    } catch (err: any) {
      onBanner(formatErrorMessage(err, 'Unable to update neighbourhood status.'));
    }
  };

  // --- State & LGA Handlers ---
  const openCreateStateModal = () => {
    setModalError(null);
    setEditingState(null);
    setStName('');
    setStCode('');
    setStCapital('');
    setStZone('South-West');
    setStSortOrder((states?.length || 37) + 1);
    setStActive(true);
    setStateModalOpen(true);
  };

  const openEditStateModal = (s: any) => {
    setModalError(null);
    setEditingState(s);
    setStName(s.name || '');
    setStCode(s.code || '');
    setStCapital(s.capitalCity || '');
    setStZone(s.geopoliticalZone || 'South-West');
    setStSortOrder(s.sortOrder ?? 10);
    setStActive(s.isActive !== false);
    setStateModalOpen(true);
  };

  const handleSaveState = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    try {
      const payload = {
        name: stName,
        code: stCode,
        capitalCity: stCapital,
        geopoliticalZone: stZone,
        sortOrder: Number(stSortOrder),
        isActive: stActive,
      };
      if (editingState) {
        await adminFetch(`/admin/locations/states/${editingState.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onBanner(`Updated state "${stName}".`);
      } else {
        await adminFetch('/admin/locations/states', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onBanner(`Created state "${stName}".`);
      }
      setStateModalOpen(false);
      await Promise.all([loadLocations(), loadNeighbourhoods()]);
    } catch (err: any) {
      setModalError(formatErrorMessage(err, 'Unable to save State record.'));
    }
  };

  const handleToggleState = async (s: any) => {
    try {
      await adminFetch(`/admin/locations/states/${s.id}/toggle`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !s.isActive }),
      });
      onBanner(`State "${s.name}" ${!s.isActive ? 'enabled' : 'disabled'}.`);
      await loadLocations();
    } catch (err: any) {
      onBanner(formatErrorMessage(err, 'Unable to update State status.'));
    }
  };

  const openCreateLgaModal = () => {
    setModalError(null);
    setEditingLga(null);
    const defaultSt = states.find((s) => s.name === 'Lagos')?.id || states[0]?.id || '';
    setLgaStateId(defaultSt);
    setLgaName('');
    setLgaSortOrder(10);
    setLgaActive(true);
    setLgaModalOpen(true);
  };

  const openEditLgaModal = (lga: any) => {
    setModalError(null);
    setEditingLga(lga);
    setLgaStateId(lga.stateId);
    setLgaName(lga.name || '');
    setLgaSortOrder(lga.sortOrder ?? 10);
    setLgaActive(lga.isActive !== false);
    setLgaModalOpen(true);
  };

  const handleSaveLga = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    try {
      const payload = {
        stateId: lgaStateId,
        name: lgaName,
        sortOrder: Number(lgaSortOrder),
        isActive: lgaActive,
      };
      if (editingLga) {
        await adminFetch(`/admin/locations/lgas/${editingLga.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onBanner(`Updated LGA "${lgaName}".`);
      } else {
        await adminFetch('/admin/locations/lgas', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onBanner(`Mapped new LGA "${lgaName}".`);
      }
      setLgaModalOpen(false);
      await loadLocations();
    } catch (err: any) {
      setModalError(formatErrorMessage(err, 'Unable to save Local Government Area.'));
    }
  };

  const handleToggleLga = async (lga: any) => {
    try {
      await adminFetch(`/admin/locations/lgas/${lga.id}/toggle`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !lga.isActive }),
      });
      onBanner(`LGA "${lga.name}" (${lga.stateName}) ${!lga.isActive ? 'enabled' : 'disabled'}.`);
      await loadLocations();
    } catch (err: any) {
      onBanner(formatErrorMessage(err, 'Unable to update LGA status.'));
    }
  };

  const selectedStateObj = states.find((s) => s.id === selectedNbStateId);

  const renderNeighbourhoodsManager = () => (
    <div className="space-y-4">
      {/* Quick Focus State Selector Bar (Lagos, Abuja, Rivers, Oyo, Ogun + All 37 States) */}
      <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-3xl">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#EAF6EE] text-[#123D32] text-[10.5px] font-extrabold uppercase tracking-wider">
              <Compass className="w-3.5 h-3.5 text-[#16845B]" /> State-Mapped House-Hunting
              Neighbourhood Tokens
            </span>
            <h3 className="text-base sm:text-lg font-extrabold text-[#17211D]">
              Key Neighbourhoods &amp; Estates Tied to Nigerian States ({totalNeighbourhoodsSeeded}{' '}
              Total)
            </h3>
            <p className="text-xs text-[#65716B] leading-relaxed">
              Curated residential &amp; commercial neighbourhoods across all 36 States + FCT with
              deep coverage in <strong>Lagos, Abuja (FCT), Rivers, Oyo, and Ogun</strong>. Add one
              or multiple comma-separated neighbourhoods to any State, edit aliases, or remove
              entries.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ActionButton
              variant="outline"
              size="sm"
              loading={loadingNeighbourhoods}
              loadingText="Refreshing…"
              onClick={loadNeighbourhoods}
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </ActionButton>
            <ActionButton
              variant="primary"
              size="sm"
              onClick={() => openAddNeighbourhoodModal(selectedNbStateId || undefined)}
            >
              <Plus className="w-3.5 h-3.5" /> Add Neighbourhood(s)
            </ActionButton>
          </div>
        </div>

        {/* Priority Focus State Pills + Searchable State Select2 */}
        <div className="grid lg:grid-cols-12 gap-3 items-end pt-1">
          <div className="lg:col-span-8 space-y-1.5">
            <div className="text-[11px] font-bold text-[#65716B]">
              Major Focus States &amp; Quick Filter:
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedNbStateId('')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                  !selectedNbStateId
                    ? 'bg-[#123D32] text-white shadow-2xs'
                    : 'bg-[#F6F7F3] border border-[#E2E7E4] text-[#4A5550] hover:bg-[#EAF6EE]'
                }`}
              >
                All 37 States ({allNeighbourhoods.length})
              </button>

              {FOCUS_STATE_CODES.map((fc) => {
                const st = states.find((s) => s.code === fc.code);
                if (!st) return null;
                const count = allNeighbourhoods.filter((n) => n.stateId === st.id).length;
                const isActive = selectedNbStateId === st.id;
                return (
                  <button
                    key={fc.code}
                    type="button"
                    onClick={() => setSelectedNbStateId(st.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-[#16845B] text-white shadow-2xs'
                        : 'bg-[#EAF6EE] border border-[#16845B]/25 text-[#123D32] hover:bg-[#D9F2E4]'
                    }`}
                  >
                    {fc.label} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-4">
            <Select2Single
              label="Filter by Any State (36 + FCT)"
              placeholder="All States (36 + FCT)"
              allowClear={true}
              value={selectedNbStateId}
              onChange={(val) => setSelectedNbStateId(val || '')}
              options={states.map((s) => ({
                value: s.id,
                label: `${s.name} (${s.code}) — ${
                  allNeighbourhoods.filter((n) => n.stateId === s.id).length
                } areas`,
              }))}
            />
          </div>
        </div>
      </div>

      {/* State-Mapped Neighbourhoods DataTable */}
      <AdminDataTable
        title={
          selectedStateObj
            ? `${selectedStateObj.name} (${selectedStateObj.code}) — Mapped Neighbourhoods (${visibleNeighbourhoods.length})`
            : `All State-Mapped House-Hunting Neighbourhoods (${visibleNeighbourhoods.length})`
        }
        subtitle="Used by the House-Hunting Natural-Language Parser, AI House-Hunting Assistant, and property location filters."
        loading={loadingNeighbourhoods}
        data={visibleNeighbourhoods}
        rowKey={(nb) => nb.id}
        defaultPageSize={25}
        exportFilename="ogalandlord-state-neighbourhoods"
        searchPlaceholder="Search neighbourhood, estate, GRA, state, corridor, or search alias…"
        select2Filters={[
          ...(!selectedNbStateId
            ? [
                {
                  key: 'stateName',
                  label: 'Parent State',
                  placeholder: 'All States',
                  getValue: (nb: any) => `${nb.stateName} (${nb.stateCode})`,
                },
              ]
            : []),
          {
            key: 'origin',
            label: 'Origin',
            placeholder: 'All Origins',
            getValue: (nb: any) => (nb.isSystemSeeded ? 'Seeded Catalog' : 'Admin Added'),
          },
          {
            key: 'status',
            label: 'Status',
            placeholder: 'All Statuses',
            getValue: (nb: any) => (nb.isActive ? 'Active' : 'Disabled'),
          },
        ]}
        columns={[
          {
            key: 'name',
            header: 'Neighbourhood / Estate',
            accessor: (nb) => nb.name,
            searchText: (nb) =>
              `${nb.name || ''} ${nb.cityOrAxis || ''} ${nb.searchAliases || ''} ${nb.stateName || ''}`,
            render: (nb) => (
              <div>
                <div className="font-bold text-[#17211D]">{nb.name}</div>
                {nb.cityOrAxis && (
                  <div className="text-[11px] text-[#65716B]">Axis / LGA: {nb.cityOrAxis}</div>
                )}
              </div>
            ),
          },
          {
            key: 'stateName',
            header: 'Tied State',
            accessor: (nb) => nb.stateName,
            render: (nb) => (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#EAF6EE] border border-[#16845B]/20 font-bold text-[#123D32] text-xs">
                {nb.stateName} ({nb.stateCode})
              </span>
            ),
          },
          {
            key: 'searchAliases',
            header: 'NL Search Match Tokens',
            accessor: (nb) => nb.searchAliases || '',
            render: (nb) => (
              <div className="flex flex-wrap gap-1 max-w-md">
                {String(nb.searchAliases || nb.name || '')
                  .split(',')
                  .map((t) => t.trim())
                  .filter(Boolean)
                  .slice(0, 5)
                  .map((tok) => (
                    <span
                      key={tok}
                      className="px-2 py-0.5 rounded bg-[#F6F7F3] border border-[#E2E7E4] font-mono text-[10.5px] text-[#4A5550]"
                    >
                      {tok}
                    </span>
                  ))}
              </div>
            ),
          },
          {
            key: 'status',
            header: 'Status',
            accessor: (nb) => (nb.isActive ? 'Active' : 'Disabled'),
            render: (nb) => (
              <div>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    nb.isActive ? 'bg-[#E9F6EE] text-[#16845B]' : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {nb.isActive ? 'Active' : 'Disabled'}
                </span>
                <div className="text-[10px] text-[#65716B] mt-0.5">
                  {nb.isSystemSeeded ? 'Seeded' : 'Admin Added'}
                </div>
              </div>
            ),
          },
          {
            key: 'actions',
            header: 'Actions',
            headerClassName: 'text-right',
            cellClassName: 'text-right whitespace-nowrap',
            sortable: false,
            render: (nb) => (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openEditNeighbourhoodModal(nb)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D8DFDC] bg-white hover:bg-[#F6F7F3] font-semibold text-xs cursor-pointer"
                >
                  <Edit3 className="w-3 h-3 text-[#123D32]" /> Edit
                </button>
                <ActionButton
                  variant={nb.isActive ? 'outline' : 'mint'}
                  size="xs"
                  loadingText="…"
                  onClick={() => handleToggleNeighbourhood(nb)}
                >
                  <Power className="w-3 h-3" />
                  {nb.isActive ? 'Disable' : 'Enable'}
                </ActionButton>
                <button
                  type="button"
                  onClick={() => setDeletingNb(nb)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-[#C94B4B] font-semibold text-xs cursor-pointer"
                  title="Remove neighbourhood from State"
                >
                  <Trash2 className="w-3 h-3" /> Remove
                </button>
              </div>
            ),
          },
        ]}
      />
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header & Top Mode Switcher */}
      <div className="bg-white rounded-2xl border border-[#E2E7E4] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#16845B]">
            <Database className="w-3.5 h-3.5" /> Master Reference Data &amp; Geography Setup
          </div>
          <h2 className="text-xl font-extrabold text-[#17211D]">
            Lookup Tables, State Neighbourhoods &amp; Nigerian LGAs
          </h2>
          <p className="text-xs text-[#65716B]">
            Manage configurable dropdown options, {totalNeighbourhoodsSeeded} State-mapped
            House-Hunting neighbourhoods, and all {totalStatesSeeded} States + {totalLgasSeeded}{' '}
            LGAs.
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-xl bg-[#F6F7F3] p-1 border border-[#E2E7E4] gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('lookups')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
              activeTab === 'lookups'
                ? 'bg-[#123D32] text-white shadow-xs'
                : 'text-[#4A5550] hover:text-[#17211D]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" /> Lookup Tables ({categories.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('neighbourhoods')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
              activeTab === 'neighbourhoods'
                ? 'bg-[#123D32] text-white shadow-xs'
                : 'text-[#4A5550] hover:text-[#17211D]'
            }`}
          >
            <Compass className="w-3.5 h-3.5" /> House-Hunting Neighbourhoods (
            {totalNeighbourhoodsSeeded})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('locations')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
              activeTab === 'locations'
                ? 'bg-[#123D32] text-white shadow-xs'
                : 'text-[#4A5550] hover:text-[#17211D]'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" /> States &amp; LGAs ({totalStatesSeeded} /{' '}
            {totalLgasSeeded})
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: CONFIGURABLE SYSTEM LOOKUP TABLES                              */}
      {/* ===================================================================== */}
      {activeTab === 'lookups' && (
        <div className="grid lg:grid-cols-12 gap-5">
          {/* Left: Lookup Categories List */}
          <div className="lg:col-span-4 space-y-2.5">
            <div className="bg-white rounded-2xl border border-[#E2E7E4] p-4 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-[#65716B] px-1">
                Quick Category Scope
              </div>

              <button
                type="button"
                onClick={() => setSelectedCategory('ALL')}
                className={`w-full text-left rounded-xl p-3 border transition-all cursor-pointer ${
                  selectedCategory === 'ALL'
                    ? 'bg-[#EAF6EE] border-[#16845B] shadow-2xs'
                    : 'bg-white border-[#E2E7E4] hover:bg-[#F6F7F3]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-xs text-[#17211D]">All Lookup Tables</span>
                  <span className="px-2 py-0.5 rounded-full bg-white border border-[#D8DFDC] text-[10px] font-bold text-[#123D32] tabular-nums">
                    {allLookupItems.filter((i) => i.category !== 'HouseHuntingArea').length}
                  </span>
                </div>
                <p className="text-[11px] text-[#65716B] mt-1">
                  View and filter options across system lookup tables.
                </p>
              </button>

              {categories.map((cat) => {
                const isSelected = cat.category === selectedCategory;
                return (
                  <button
                    key={cat.category}
                    type="button"
                    onClick={() => setSelectedCategory(cat.category)}
                    className={`w-full text-left rounded-xl p-3 border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#EAF6EE] border-[#16845B] shadow-2xs'
                        : 'bg-white border-[#E2E7E4] hover:bg-[#F6F7F3]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs text-[#17211D]">{cat.title}</span>
                      <span className="px-2 py-0.5 rounded-full bg-white border border-[#D8DFDC] text-[10px] font-bold text-[#123D32] tabular-nums">
                        {cat.activeCount} / {cat.totalCount}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#65716B] mt-1 line-clamp-2">
                      {cat.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Selected Lookup Table DataTable (or State-Mapped Neighbourhoods when HouseHuntingArea is selected) */}
          <div className="lg:col-span-8">
            {selectedCategory === 'HouseHuntingArea' ? (
              renderNeighbourhoodsManager()
            ) : (
              <AdminDataTable
                title={activeCategoryMeta.title}
                subtitle={activeCategoryMeta.description}
                loading={loadingLookups}
                data={visibleLookupItems}
                rowKey={(item) => item.id}
                defaultPageSize={10}
                exportFilename="ogalandlord-lookup-options"
                searchPlaceholder="Search label, option key, or description…"
                headerActions={
                  <>
                    <ActionButton
                      variant="outline"
                      size="sm"
                      loadingText="Refreshing…"
                      onClick={loadLookups}
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Refresh
                    </ActionButton>
                    <ActionButton variant="primary" size="sm" onClick={openCreateLookupModal}>
                      <Plus className="w-3.5 h-3.5" /> Add Lookup Option
                    </ActionButton>
                  </>
                }
                select2Filters={[
                  ...(selectedCategory === 'ALL'
                    ? [
                        {
                          key: 'category',
                          label: 'Lookup Category',
                          placeholder: 'All Categories',
                          getValue: (item: any) =>
                            categoryTitleMap[item.category] || item.category,
                        },
                      ]
                    : []),
                  {
                    key: 'origin',
                    label: 'Option Origin',
                    placeholder: 'All Origins',
                    getValue: (item: any) =>
                      item.isSystemSeeded ? 'Built-in Default' : 'Admin Custom',
                  },
                  {
                    key: 'status',
                    label: 'Status',
                    placeholder: 'All Statuses',
                    getValue: (item: any) => (item.isActive ? 'Active' : 'Disabled'),
                  },
                ]}
                columns={[
                  {
                    key: 'label',
                    header: 'Display Label & Notes',
                    accessor: (item) => item.label,
                    searchText: (item) =>
                      `${item.label || ''} ${item.description || ''} ${
                        categoryTitleMap[item.category] || item.category
                      }`,
                    render: (item) => (
                      <div>
                        <div className="font-bold text-[#17211D]">{item.label}</div>
                        {selectedCategory === 'ALL' && (
                          <div className="text-[10.5px] font-semibold text-[#16845B]">
                            {categoryTitleMap[item.category] || item.category}
                          </div>
                        )}
                        {item.description && (
                          <div className="text-[11px] text-[#65716B] mt-0.5">
                            {item.description}
                          </div>
                        )}
                      </div>
                    ),
                  },
                  {
                    key: 'code',
                    header: 'Option Key',
                    accessor: (item) => item.code,
                    render: (item) => (
                      <div>
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#F6F7F3] border border-[#E2E7E4] text-[#123D32]">
                          {item.code}
                        </span>
                        <div className="text-[10px] text-[#65716B] mt-1">
                          {item.isSystemSeeded ? 'Built-in Default' : 'Admin Custom'}
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: 'sortOrder',
                    header: 'Order',
                    headerClassName: 'text-center',
                    cellClassName: 'text-center font-semibold',
                    accessor: (item) => item.sortOrder ?? 0,
                    render: (item) => item.sortOrder,
                  },
                  {
                    key: 'status',
                    header: 'Status',
                    accessor: (item) => (item.isActive ? 'Active' : 'Disabled'),
                    render: (item) => (
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          item.isActive
                            ? 'bg-[#E9F6EE] text-[#16845B]'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {item.isActive ? 'Active' : 'Disabled'}
                      </span>
                    ),
                  },
                  {
                    key: 'actions',
                    header: 'Actions',
                    headerClassName: 'text-right',
                    cellClassName: 'text-right',
                    sortable: false,
                    render: (item) => (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditLookupModal(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D8DFDC] bg-white hover:bg-[#F6F7F3] font-semibold cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3 text-[#123D32]" /> Edit
                        </button>
                        <ActionButton
                          variant={item.isActive ? 'outline' : 'mint'}
                          size="xs"
                          loadingText="Updating…"
                          onClick={() => handleToggleLookup(item)}
                        >
                          <Power className="w-3 h-3" />
                          {item.isActive ? 'Disable' : 'Enable'}
                        </ActionButton>
                      </div>
                    ),
                  },
                ]}
              />
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: DEDICATED STATE-MAPPED HOUSE-HUNTING NEIGHBOURHOODS            */}
      {/* ===================================================================== */}
      {activeTab === 'neighbourhoods' && renderNeighbourhoodsManager()}

      {/* ===================================================================== */}
      {/* TAB 3: NIGERIAN STATES (36 + FCT) & MAPPED LGAs (774) DATATABLES      */}
      {/* ===================================================================== */}
      {activeTab === 'locations' && (
        <div className="space-y-6">
          {/* Table 3A: All 37 Nigerian States + FCT DataTable */}
          <AdminDataTable
            title={`Nigerian States & FCT (${states.length})`}
            subtitle="Manage all 36 constitutional States + Federal Capital Territory, with direct access to each State's mapped Neighbourhoods and LGAs."
            loading={loadingLocations}
            data={states}
            rowKey={(s) => s.id}
            defaultPageSize={10}
            exportFilename="ogalandlord-nigeria-states"
            searchPlaceholder="Search state name, 2-letter code, capital city, or zone…"
            headerActions={
              <ActionButton variant="primary" size="sm" onClick={openCreateStateModal}>
                <Plus className="w-3.5 h-3.5" /> Add State
              </ActionButton>
            }
            select2Filters={[
              {
                key: 'zone',
                label: 'Geopolitical Zone',
                placeholder: 'All 6 Geopolitical Zones',
                getValue: (s: any) => s.geopoliticalZone,
              },
              {
                key: 'status',
                label: 'Status',
                placeholder: 'All Statuses',
                getValue: (s: any) => (s.isActive ? 'Active' : 'Disabled'),
              },
            ]}
            columns={[
              {
                key: 'code',
                header: 'Code',
                accessor: (s) => s.code,
                render: (s) => (
                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-[#123D32]/10 text-[#123D32]">
                    {s.code}
                  </span>
                ),
              },
              {
                key: 'name',
                header: 'State / Territory',
                accessor: (s) => s.name,
                render: (s) => <span className="font-bold text-sm text-[#17211D]">{s.name}</span>,
              },
              {
                key: 'capitalCity',
                header: 'Capital City',
                accessor: (s) => s.capitalCity,
                render: (s) => <span className="font-medium">{s.capitalCity}</span>,
              },
              {
                key: 'geopoliticalZone',
                header: 'Geopolitical Zone',
                accessor: (s) => s.geopoliticalZone,
                render: (s) => (
                  <span className="px-2.5 py-0.5 rounded-lg bg-[#F6F7F3] border border-[#E2E7E4] font-semibold text-[#4A5550]">
                    {s.geopoliticalZone}
                  </span>
                ),
              },
              {
                key: 'neighbourhoods',
                header: 'Neighbourhoods',
                headerClassName: 'text-center',
                cellClassName: 'text-center',
                accessor: (s) => s.totalNeighbourhoods ?? 0,
                render: (s) => (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedNbStateId(s.id);
                      setActiveTab('neighbourhoods');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EAF6EE] hover:bg-[#D9F2E4] text-[#123D32] font-bold text-xs cursor-pointer"
                  >
                    <Compass className="w-3 h-3 text-[#16845B]" />
                    {s.activeNeighbourhoods ?? 0}/{s.totalNeighbourhoods ?? 0} Areas
                  </button>
                ),
              },
              {
                key: 'lgas',
                header: 'Mapped LGAs',
                headerClassName: 'text-center',
                cellClassName: 'text-center',
                accessor: (s) => s.totalLgas ?? 0,
                render: (s) => (
                  <span className="font-bold text-[#123D32]">
                    {s.activeLgas}/{s.totalLgas} LGAs
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                accessor: (s) => (s.isActive ? 'Active' : 'Disabled'),
                render: (s) => (
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      s.isActive ? 'bg-[#E9F6EE] text-[#16845B]' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {s.isActive ? 'Active' : 'Disabled'}
                  </span>
                ),
              },
              {
                key: 'actions',
                header: 'Actions',
                headerClassName: 'text-right',
                cellClassName: 'text-right whitespace-nowrap',
                sortable: false,
                render: (s) => (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openAddNeighbourhoodModal(s.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#16845B]/30 bg-[#EAF6EE] hover:bg-[#D9F2E4] text-[#123D32] font-semibold cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Add Areas
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditStateModal(s)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D8DFDC] bg-white hover:bg-[#F6F7F3] font-semibold cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3 text-[#123D32]" /> Edit
                    </button>
                    <ActionButton
                      variant={s.isActive ? 'outline' : 'mint'}
                      size="xs"
                      loadingText="…"
                      onClick={() => handleToggleState(s)}
                    >
                      <Power className="w-3 h-3" />
                      {s.isActive ? 'Disable' : 'Enable'}
                    </ActionButton>
                  </div>
                ),
              },
            ]}
          />

          {/* Table 3B: All 774 Mapped Local Government Areas DataTable */}
          <AdminDataTable
            title={`Mapped Local Government Areas (${allLgas.length})`}
            subtitle="All 774 Nigerian LGAs mapped to their parent State. Use the Select2 State filter to drill into one or multiple states simultaneously."
            loading={loadingLocations}
            data={allLgas}
            rowKey={(lga) => lga.id}
            defaultPageSize={25}
            exportFilename="ogalandlord-nigeria-774-lgas"
            searchPlaceholder="Search LGA name (e.g. Eti-Osa, Ikeja, AMAC, Obio/Akpor)…"
            headerActions={
              <ActionButton variant="primary" size="sm" onClick={openCreateLgaModal}>
                <Plus className="w-3.5 h-3.5" /> Add Mapped LGA
              </ActionButton>
            }
            select2Filters={[
              {
                key: 'stateName',
                label: 'Mapped State (36 + FCT)',
                placeholder: 'Search & select State(s)…',
                getValue: (lga: any) => `${lga.stateName} (${lga.stateCode})`,
              },
              {
                key: 'status',
                label: 'Status',
                placeholder: 'All Statuses',
                getValue: (lga: any) => (lga.isActive ? 'Active' : 'Disabled'),
              },
            ]}
            columns={[
              {
                key: 'name',
                header: 'Local Government Area (LGA)',
                accessor: (lga) => lga.name,
                render: (lga) => <span className="font-bold text-[#17211D]">{lga.name}</span>,
              },
              {
                key: 'stateName',
                header: 'Mapped State',
                accessor: (lga) => lga.stateName,
                searchText: (lga) => `${lga.stateName} ${lga.stateCode}`,
                render: (lga) => (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#F6F7F3] border border-[#E2E7E4] font-semibold text-[#123D32]">
                    {lga.stateName} ({lga.stateCode})
                  </span>
                ),
              },
              {
                key: 'sortOrder',
                header: 'Order',
                headerClassName: 'text-center',
                cellClassName: 'text-center font-semibold',
                accessor: (lga) => lga.sortOrder ?? 0,
                render: (lga) => lga.sortOrder,
              },
              {
                key: 'status',
                header: 'Status',
                accessor: (lga) => (lga.isActive ? 'Active' : 'Disabled'),
                render: (lga) => (
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      lga.isActive ? 'bg-[#E9F6EE] text-[#16845B]' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    {lga.isActive ? 'Active' : 'Disabled'}
                  </span>
                ),
              },
              {
                key: 'actions',
                header: 'Actions',
                headerClassName: 'text-right',
                cellClassName: 'text-right',
                sortable: false,
                render: (lga) => (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditLgaModal(lga)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D8DFDC] bg-white hover:bg-[#F6F7F3] font-semibold cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3 text-[#123D32]" /> Edit
                    </button>
                    <ActionButton
                      variant={lga.isActive ? 'outline' : 'mint'}
                      size="xs"
                      loadingText="…"
                      onClick={() => handleToggleLga(lga)}
                    >
                      {lga.isActive ? 'Disable' : 'Enable'}
                    </ActionButton>
                  </div>
                ),
              },
            ]}
          />
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL A: ADD NEIGHBOURHOOD(S) TO STATE (COMMA-SEPARATED SUPPORTED)    */}
      {/* ===================================================================== */}
      {nbCreateModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-[#17211D]">
                Add Neighbourhood(s) to State
              </h3>
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setNbCreateModalOpen(false);
                }}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ModalErrorAlert error={modalError} onDismiss={() => setModalError(null)} />

            <form onSubmit={handleCreateNeighbourhoods} className="space-y-3.5">
              <div>
                <Select2Single
                  label="Parent State (36 States + FCT)"
                  allowClear={false}
                  value={nbStateId}
                  onChange={(val) => setNbStateId(val)}
                  options={states.map((s) => ({
                    value: s.id,
                    label: `${s.name} (${s.code}) — Capital: ${s.capitalCity}`,
                  }))}
                />
              </div>

              <div>
                <label className="block font-semibold text-[#17211D] mb-1">
                  Neighbourhood Name(s) — Comma-Separated Supported
                </label>
                <textarea
                  required
                  rows={3}
                  value={nbNamesCsv}
                  onChange={(e) => setNbNamesCsv(e.target.value)}
                  placeholder="e.g. Sangotedo Phase 2, Abijo GRA, Lakowe Lakes, Beechwood Estate"
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm outline-none focus:border-[#16845B]"
                />
                <p className="text-[11px] text-[#65716B] mt-1">
                  Enter a single neighbourhood or multiple neighbourhoods separated by commas.
                </p>

                {parsedCsvPreview.length > 0 && (
                  <div className="mt-2 rounded-xl bg-[#EAF6EE] border border-[#16845B]/25 p-2.5 space-y-1.5">
                    <div className="text-[11px] font-bold text-[#123D32]">
                      {parsedCsvPreview.length} neighbourhood
                      {parsedCsvPreview.length > 1 ? 's' : ''} ready to save:
                    </div>
                    <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                      {parsedCsvPreview.map((item) => (
                        <span
                          key={item}
                          className="px-2 py-0.5 rounded-md bg-white border border-[#16845B]/25 text-[11px] font-semibold text-[#123D32]"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">
                    City / LGA / Corridor (Optional)
                  </label>
                  <input
                    value={nbCityOrAxis}
                    onChange={(e) => setNbCityOrAxis(e.target.value)}
                    placeholder="e.g. Eti-Osa, Ikeja, AMAC"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Starting Sort Order</label>
                  <input
                    type="number"
                    value={nbSortOrder}
                    onChange={(e) => setNbSortOrder(Number(e.target.value) || 10)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>

              {parsedCsvPreview.length <= 1 && (
                <div>
                  <label className="block font-semibold mb-1">
                    NL Search Aliases (Optional, comma-separated)
                  </label>
                  <input
                    value={nbSearchAliases}
                    onChange={(e) => setNbSearchAliases(e.target.value)}
                    placeholder="Auto-generated from name if left blank"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm font-mono"
                  />
                </div>
              )}

              <label className="inline-flex items-center gap-2 font-semibold pt-1">
                <input
                  type="checkbox"
                  checked={nbActive}
                  onChange={(e) => setNbActive(e.target.checked)}
                />
                Enabled for House-Hunting &amp; Property Search
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E7E4]">
                <ActionButton variant="outline" onClick={() => setNbCreateModalOpen(false)}>
                  Cancel
                </ActionButton>
                <ActionButton type="submit" variant="primary" loadingText="Saving…">
                  {parsedCsvPreview.length > 1
                    ? `Add ${parsedCsvPreview.length} Neighbourhoods`
                    : 'Add Neighbourhood'}
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL B: EDIT NEIGHBOURHOOD                                           */}
      {/* ===================================================================== */}
      {editingNb && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-[#17211D]">
                Edit Neighbourhood — {editingNb.name}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setEditingNb(null);
                }}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ModalErrorAlert error={modalError} onDismiss={() => setModalError(null)} />

            <form onSubmit={handleUpdateNeighbourhood} className="space-y-3.5">
              <div>
                <Select2Single
                  label="Tied State"
                  allowClear={false}
                  value={nbStateId}
                  onChange={(val) => setNbStateId(val)}
                  options={states.map((s) => ({
                    value: s.id,
                    label: `${s.name} (${s.code})`,
                  }))}
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Neighbourhood / Estate Name</label>
                <input
                  required
                  value={editNbName}
                  onChange={(e) => setEditNbName(e.target.value)}
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">City / LGA / Corridor</label>
                  <input
                    value={nbCityOrAxis}
                    onChange={(e) => setNbCityOrAxis(e.target.value)}
                    placeholder="e.g. Eti-Osa, Obio/Akpor"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Sort Order</label>
                  <input
                    type="number"
                    value={nbSortOrder}
                    onChange={(e) => setNbSortOrder(Number(e.target.value) || 10)}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  NL Search Match Aliases (comma-separated)
                </label>
                <input
                  value={nbSearchAliases}
                  onChange={(e) => setNbSearchAliases(e.target.value)}
                  placeholder="e.g. lekki phase 1,lekki phase i,phase 1 lekki"
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm font-mono"
                />
              </div>

              <label className="inline-flex items-center gap-2 font-semibold pt-1">
                <input
                  type="checkbox"
                  checked={nbActive}
                  onChange={(e) => setNbActive(e.target.checked)}
                />
                Neighbourhood Active
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E7E4]">
                <ActionButton variant="outline" onClick={() => setEditingNb(null)}>
                  Cancel
                </ActionButton>
                <ActionButton type="submit" variant="primary" loadingText="Saving…">
                  Save Changes
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL C: STYLED WARNING DIALOG FOR NEIGHBOURHOOD REMOVAL              */}
      {/* ===================================================================== */}
      <WarningConfirmDialog
        open={Boolean(deletingNb)}
        title="Remove Neighbourhood from State"
        itemLabel={deletingNb ? `${deletingNb.name} (${deletingNb.stateName})` : undefined}
        description={
          deletingNb
            ? `Are you sure you want to remove "${deletingNb.name}" from ${deletingNb.stateName}?`
            : ''
        }
        warningNote="Removing this neighbourhood immediately updates State location dropdowns and refreshes the House-Hunting neighbourhood token cache."
        confirmText={deletingNb ? `Remove from ${deletingNb.stateName}` : 'Remove Neighbourhood'}
        onCancel={() => setDeletingNb(null)}
        onConfirm={handleConfirmDeleteNeighbourhood}
      />

      {/* ===================================================================== */}
      {/* MODAL 1: ADD / EDIT LOOKUP ITEM                                       */}
      {/* ===================================================================== */}
      {lookupModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-[#17211D]">
                {editingLookup
                  ? `Edit Lookup Option — ${editingLookup.label}`
                  : 'Add New Lookup Option'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setLookupModalOpen(false);
                }}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ModalErrorAlert error={modalError} onDismiss={() => setModalError(null)} />

            <form onSubmit={handleSaveLookup} className="space-y-3">
              <div>
                {editingLookup ? (
                  <div>
                    <label className="block font-semibold mb-1">Lookup Table Category</label>
                    <input
                      disabled
                      value={categoryTitleMap[lkCategory] || lkCategory}
                      className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm bg-[#F6F7F3]"
                    />
                  </div>
                ) : (
                  <Select2Single
                    label="Lookup Table Category"
                    allowClear={false}
                    value={lkCategory}
                    onChange={(val) => setLkCategory(val)}
                    options={categories
                      .filter((c) => c.category !== 'HouseHuntingArea')
                      .map((c) => ({
                        value: c.category,
                        label: c.title,
                      }))}
                  />
                )}
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block font-semibold mb-1">Display Label</label>
                  <input
                    required
                    value={lkLabel}
                    onChange={(e) => setLkLabel(e.target.value)}
                    placeholder="e.g. Executive Short-Let Villa"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Sort Order</label>
                  <input
                    type="number"
                    value={lkSortOrder}
                    onChange={(e) => setLkSortOrder(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  Option Key (Auto-generated if left blank)
                </label>
                <input
                  disabled={Boolean(editingLookup?.isSystemSeeded)}
                  value={lkCode}
                  onChange={(e) => setLkCode(e.target.value)}
                  placeholder="e.g. ExecutiveShortLetVilla"
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm font-mono disabled:bg-[#F6F7F3]"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Description / Guidance Note</label>
                <input
                  value={lkDescription}
                  onChange={(e) => setLkDescription(e.target.value)}
                  placeholder="Short description of when landlords use this option"
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                />
              </div>

              <label className="inline-flex items-center gap-2 font-semibold pt-1">
                <input
                  type="checkbox"
                  checked={lkActive}
                  onChange={(e) => setLkActive(e.target.checked)}
                />
                Enabled for selection across forms
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E7E4]">
                <ActionButton variant="outline" onClick={() => setLookupModalOpen(false)}>
                  Cancel
                </ActionButton>
                <ActionButton type="submit" variant="primary" loadingText="Saving Option…">
                  {editingLookup ? 'Save Changes' : 'Create Lookup Option'}
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: ADD / EDIT STATE                                             */}
      {/* ===================================================================== */}
      {stateModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-[#17211D]">
                {editingState ? `Edit State — ${editingState.name}` : 'Add State / Territory'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setStateModalOpen(false);
                }}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ModalErrorAlert error={modalError} onDismiss={() => setModalError(null)} />

            <form onSubmit={handleSaveState} className="space-y-3">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block font-semibold mb-1">State Name</label>
                  <input
                    required
                    value={stName}
                    onChange={(e) => setStName(e.target.value)}
                    placeholder="e.g. Lagos"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">2-Letter Code</label>
                  <input
                    required
                    maxLength={4}
                    value={stCode}
                    onChange={(e) => setStCode(e.target.value.toUpperCase())}
                    placeholder="LA"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm font-mono uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Capital City</label>
                  <input
                    required
                    value={stCapital}
                    onChange={(e) => setStCapital(e.target.value)}
                    placeholder="e.g. Ikeja"
                    className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <Select2Single
                    label="Geopolitical Zone"
                    allowClear={false}
                    value={stZone}
                    onChange={(val) => setStZone(val)}
                    options={GEOPOLITICAL_ZONES.map((z) => ({ value: z, label: z }))}
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 font-semibold pt-1">
                <input
                  type="checkbox"
                  checked={stActive}
                  onChange={(e) => setStActive(e.target.checked)}
                />
                State Active
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E7E4]">
                <ActionButton variant="outline" onClick={() => setStateModalOpen(false)}>
                  Cancel
                </ActionButton>
                <ActionButton type="submit" variant="primary" loadingText="Saving State…">
                  {editingState ? 'Save State' : 'Create State'}
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 3: ADD / EDIT MAPPED LGA                                        */}
      {/* ===================================================================== */}
      {lgaModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-[#17211D]">
                {editingLga ? `Edit LGA — ${editingLga.name}` : 'Map New Local Government Area'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setLgaModalOpen(false);
                }}
                className="p-1.5 rounded-lg hover:bg-[#F6F7F3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ModalErrorAlert error={modalError} onDismiss={() => setModalError(null)} />

            <form onSubmit={handleSaveLga} className="space-y-3">
              <div>
                <Select2Single
                  label="Parent State (Searchable)"
                  allowClear={false}
                  value={lgaStateId}
                  onChange={(val) => setLgaStateId(val)}
                  options={states.map((s) => ({
                    value: s.id,
                    label: `${s.name} (${s.code})`,
                  }))}
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Local Government Area Name</label>
                <input
                  required
                  value={lgaName}
                  onChange={(e) => setLgaName(e.target.value)}
                  placeholder="e.g. Eti-Osa"
                  className="w-full rounded-xl border border-[#D8DFDC] px-3 py-2 text-sm"
                />
              </div>

              <label className="inline-flex items-center gap-2 font-semibold pt-1">
                <input
                  type="checkbox"
                  checked={lgaActive}
                  onChange={(e) => setLgaActive(e.target.checked)}
                />
                LGA Active for Property Selection
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E7E4]">
                <ActionButton variant="outline" onClick={() => setLgaModalOpen(false)}>
                  Cancel
                </ActionButton>
                <ActionButton type="submit" variant="primary" loadingText="Saving LGA…">
                  {editingLga ? 'Save LGA Changes' : 'Save Mapped LGA'}
                </ActionButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
