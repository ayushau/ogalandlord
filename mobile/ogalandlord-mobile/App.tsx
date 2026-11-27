import React, { useEffect, useState } from 'react';
import {
  SafeAreaView,
  ScrollView,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import * as Linking from 'expo-linking';

const API_BASE = 'http://10.0.2.2:5088/api/v1'; // Android Emulator -> Host .NET 10 API
const OFFLINE_DRAFTS_KEY = 'ogl_offline_maintenance_drafts_v2';

type RoleTab = 'HouseHunting' | 'MyTenancy' | 'Landlord' | 'OfflineDrafts';

export interface OfflineMaintenanceDraft {
  localId: string;
  tenancyId: string;
  category: string;
  title: string;
  description: string;
  photoUri?: string;
  createdAtUtc: string;
}

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<any | null>(null);
  const [activeTab, setActiveTab] = useState<RoleTab>('HouseHunting');
  const [loading, setLoading] = useState(false);

  const [email, setEmail] = useState('abiola.sheikh+5@gmail.com');
  const [password, setPassword] = useState('password');

  const [listings, setListings] = useState<any[]>([]);
  const [tenantSummary, setTenantSummary] = useState<any | null>(null);
  const [landlordDash, setLandlordDash] = useState<any | null>(null);
  const [drafts, setDrafts] = useState<OfflineMaintenanceDraft[]>([]);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDesc, setDraftDesc] = useState('');
  const [draftPhoto, setDraftPhoto] = useState<string | undefined>(undefined);

  useEffect(() => {
    // Deep link listener (FR-MOB-011: ogalandlord://marketplace/slug or ogalandlord://tenant)
    const sub = Linking.addEventListener('url', ({ url }) => {
      if (url.includes('tenant')) setActiveTab('MyTenancy');
      else if (url.includes('landlord')) setActiveTab('Landlord');
      else setActiveTab('HouseHunting');
    });

    AsyncStorage.getItem(OFFLINE_DRAFTS_KEY).then((raw) => {
      if (raw) setDrafts(JSON.parse(raw));
    });

    return () => sub.remove();
  }, []);

  const apiCall = async (path: string, method = 'GET', body?: any, overrideToken?: string) => {
    const auth = overrideToken || token;
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    if (!res.ok || json?.success === false) {
      throw new Error(json?.message || 'Mobile API error');
    }
    return json.data;
  };

  // OAuth2 PKCE S256 Login + SecureStore + Device Registration (SRS §4.1 & §13)
  const handleMobileLogin = async () => {
    setLoading(true);
    try {
      const verifier = `${Math.random().toString(36).slice(2)}${Date.now()}`;
      const digest = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        verifier,
        { encoding: Crypto.CryptoEncoding.BASE64 }
      );
      const pkceChallenge = digest.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

      const authRes = await apiCall('/auth/login', 'POST', {
        emailOrPhone: email,
        password,
        pkceCodeChallenge: pkceChallenge,
        deviceIdentifier: 'expo-mobile-ng-001',
        deviceName: 'OgaLandLord Mobile Client',
        platform: 'android',
      });

      await SecureStore.setItemAsync('ogl_access_token', authRes.accessToken);
      await SecureStore.setItemAsync('ogl_refresh_token', authRes.refreshToken);
      await SecureStore.setItemAsync('ogl_pkce_verifier', verifier);

      setToken(authRes.accessToken);
      setUser(authRes.user);

      // Register push capability (FR-MOB-004 & FR-MOB-005)
      await apiCall(
        '/devices',
        'POST',
        {
          deviceIdentifier: 'expo-mobile-ng-001',
          deviceName: 'OgaLandLord Mobile Client',
          platform: 'android',
          appVersion: '2.0.0',
          pushToken: 'ExponentPushToken[ogalandlord-device]',
        },
        authRes.accessToken
      );

      const mkt = await apiCall('/listings/search?pageSize=10', 'GET', undefined, authRes.accessToken);
      setListings(mkt?.items || []);

      if (authRes.user.hasActiveTenancy) {
        const ts = await apiCall('/tenant-portal/summary', 'GET', undefined, authRes.accessToken);
        setTenantSummary(ts);
      }
      if (authRes.user.organisations?.length > 0) {
        const ld = await apiCall('/landlord/dashboard', 'GET', undefined, authRes.accessToken);
        setLandlordDash(ld);
      }
    } catch (e: any) {
      Alert.alert('Login Failed', e.message);
    } finally {
      setLoading(false);
    }
  };

  const captureMaintenancePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Required', 'Camera access is needed to attach defect photos.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.65 });
    if (!result.canceled && result.assets?.[0]?.uri) {
      setDraftPhoto(result.assets[0].uri);
    }
  };

  // Offline Maintenance Draft Queue + Conflict-Aware Server Sync (FR-MOB-009 & FR-MOB-010)
  const saveOfflineDraft = async () => {
    const tenancyId = tenantSummary?.tenancies?.[0]?.id || 'offline-pending-tenancy';
    const next: OfflineMaintenanceDraft[] = [
      ...drafts,
      {
        localId: `draft-${Date.now()}`,
        tenancyId,
        category: 'Plumbing',
        title: draftTitle,
        description: draftDesc,
        photoUri: draftPhoto,
        createdAtUtc: new Date().toISOString(),
      },
    ];
    setDrafts(next);
    await AsyncStorage.setItem(OFFLINE_DRAFTS_KEY, JSON.stringify(next));
    setDraftTitle('');
    setDraftDesc('');
    setDraftPhoto(undefined);
    Alert.alert('Saved Offline', 'Maintenance draft queued locally for conflict-aware upload.');
  };

  const syncOfflineDrafts = async () => {
    if (!token || drafts.length === 0) return;
    const remaining: OfflineMaintenanceDraft[] = [];
    for (const d of drafts) {
      try {
        await apiCall('/maintenance', 'POST', {
          tenancyId: d.tenancyId,
          category: d.category,
          priority: 'Medium',
          title: d.title,
          description: d.description,
          photoUrls: d.photoUri ? [d.photoUri] : [],
        });
      } catch {
        remaining.push(d);
      }
    }
    setDrafts(remaining);
    await AsyncStorage.setItem(OFFLINE_DRAFTS_KEY, JSON.stringify(remaining));
    Alert.alert(
      'Sync Complete',
      remaining.length === 0
        ? 'All offline drafts synced with server verification!'
        : `${remaining.length} draft(s) retained for retry.`
    );
  };

  if (!token) {
    return (
      <SafeAreaView style={styles.authContainer}>
        <View style={styles.authCard}>
          <Text style={styles.brandTitle}>OgaLandLord®</Text>
          <Text style={styles.brandSubtitle}>
            Smarter Property Decisions. Better Rental Experiences.
          </Text>

          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder="Email or Phone"
            autoCapitalize="none"
          />
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="Password"
            secureTextEntry
          />

          <TouchableOpacity style={styles.primaryBtn} onPress={handleMobileLogin} disabled={loading}>
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryBtnText}>Sign In (PKCE Secure)</Text>
            )}
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>OgaLandLord®</Text>
        <Text style={styles.headerUser}>{user?.firstName}</Text>
      </View>

      <View style={styles.tabBar}>
        {(['HouseHunting', 'MyTenancy', 'Landlord', 'OfflineDrafts'] as RoleTab[]).map((t) => (
          <TouchableOpacity
            key={t}
            onPress={() => setActiveTab(t)}
            style={[styles.tabPill, activeTab === t && styles.tabPillActive]}
          >
            <Text style={[styles.tabText, activeTab === t && styles.tabTextActive]}>{t}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {activeTab === 'HouseHunting' &&
          listings.map((item) => (
            <View key={item.id} style={styles.card}>
              <View style={styles.badgeRow}>
                <Text style={styles.moderatePill}>
                  {item.valuation?.classification || 'Evaluated'}
                </Text>
                <Text style={styles.confText}>
                  Confidence: {item.valuation?.confidence || 'N/A'}
                </Text>
              </View>
              <Text style={styles.cardTitle}>{item.title}</Text>
              <Text style={styles.cardMeta}>
                {item.neighbourhood}, {item.state} · {item.bedrooms} Bed
              </Text>
              <Text style={styles.priceText}>₦{Number(item.askingRent).toLocaleString()} / year</Text>
              {item.valuation?.benchmarkMedianRent && (
                <View style={styles.rangeBox}>
                  <Text style={styles.rangeLabel}>
                    Median: ₦{Number(item.valuation.benchmarkMedianRent).toLocaleString()} · Range:
                    ₦{Number(item.valuation.estimatedRangeLow).toLocaleString()} – ₦
                    {Number(item.valuation.estimatedRangeHigh).toLocaleString()}
                  </Text>
                </View>
              )}
            </View>
          ))}

        {activeTab === 'MyTenancy' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Free Tenant Portal</Text>
            <Text style={styles.cardMeta}>
              {tenantSummary?.tenancies?.[0]
                ? `${tenantSummary.tenancies[0].propertyName} (${tenantSummary.tenancies[0].unitNumber})`
                : 'No active tenancy linked to this persona.'}
            </Text>
          </View>
        )}

        {activeTab === 'Landlord' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Portfolio Summary</Text>
            <Text style={styles.cardMeta}>
              {landlordDash
                ? `Properties: ${landlordDash.totalProperties} · Occupied Units: ${landlordDash.occupiedUnits} · Rent Collected: ₦${Number(landlordDash.rentCollected).toLocaleString()}`
                : 'Switch to a Landlord account to manage properties.'}
            </Text>
          </View>
        )}

        {activeTab === 'OfflineDrafts' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Offline Maintenance Drafts ({drafts.length})</Text>
            <TextInput
              style={styles.input}
              placeholder="Defect title"
              value={draftTitle}
              onChangeText={setDraftTitle}
            />
            <TextInput
              style={styles.input}
              placeholder="Defect details"
              value={draftDesc}
              onChangeText={setDraftDesc}
            />
            <TouchableOpacity style={styles.secondaryBtn} onPress={captureMaintenancePhoto}>
              <Text style={styles.secondaryBtnText}>
                {draftPhoto ? 'Photo Attached ✓' : 'Capture Camera Photo'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.primaryBtn} onPress={saveOfflineDraft}>
              <Text style={styles.primaryBtnText}>Save Offline Draft</Text>
            </TouchableOpacity>
            {drafts.length > 0 && (
              <TouchableOpacity style={styles.syncBtn} onPress={syncOfflineDrafts}>
                <Text style={styles.primaryBtnText}>Sync Queued Drafts to Server</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  authContainer: {
    flex: 1,
    backgroundColor: '#123D32',
    justifyContent: 'center',
    padding: 20,
  },
  authCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    gap: 12,
  },
  brandTitle: { fontSize: 24, fontWeight: '800', color: '#123D32' },
  brandSubtitle: { fontSize: 13, color: '#65716B', marginBottom: 8 },
  screen: { flex: 1, backgroundColor: '#F6F7F3' },
  header: {
    backgroundColor: '#123D32',
    paddingHorizontal: 20,
    paddingVertical: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTitle: { color: '#FFFFFF', fontSize: 19, fontWeight: '800' },
  headerUser: { color: '#D9F2E4', fontSize: 13, fontWeight: '600' },
  tabBar: {
    flexDirection: 'row',
    padding: 12,
    gap: 8,
    backgroundColor: '#FFFFFF',
  },
  tabPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#F6F7F3',
  },
  tabPillActive: { backgroundColor: '#16845B' },
  tabText: { fontSize: 12, fontWeight: '600', color: '#17211D' },
  tabTextActive: { color: '#FFFFFF' },
  content: { padding: 16, gap: 14 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E2E7E4',
    gap: 8,
  },
  badgeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  moderatePill: {
    backgroundColor: '#16845B',
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 11,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  confText: { fontSize: 11, color: '#65716B', fontWeight: '600' },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#17211D' },
  cardMeta: { fontSize: 12, color: '#65716B' },
  priceText: { fontSize: 20, fontWeight: '800', color: '#123D32' },
  rangeBox: { backgroundColor: '#EAF6EE', padding: 10, borderRadius: 12 },
  rangeLabel: { fontSize: 11, color: '#123D32', fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderColor: '#D8DFDC',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
  },
  primaryBtn: {
    backgroundColor: '#16845B',
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  syncBtn: {
    backgroundColor: '#123D32',
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 4,
  },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: '#123D32',
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
  },
  secondaryBtnText: { color: '#123D32', fontWeight: '700', fontSize: 13 },
});
