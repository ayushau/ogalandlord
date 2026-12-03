import React, { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Mail, Smartphone } from 'lucide-react';
import { ActionButton } from '@shared-ui/ActionButton';
import { MobileAppStoreBadges } from '@shared-ui/MobileAppStoreBadges';

interface MobileAppLinksSetupProps {
  adminFetch: <T = any>(path: string, options?: RequestInit) => Promise<T>;
  onBanner: (msg: string) => void;
}

const DEFAULT_PLAY_URL = 'https://play.google.com/store/apps/details?id=ng.ogalandlord.app';
const DEFAULT_APPLE_URL = 'https://apps.apple.com/app/ogalandlord/id6730000000';

export const MobileAppLinksSetup: React.FC<MobileAppLinksSetupProps> = ({
  adminFetch,
  onBanner,
}) => {
  const [loading, setLoading] = useState(true);
  const [googlePlayStoreUrl, setGooglePlayStoreUrl] = useState(DEFAULT_PLAY_URL);
  const [appleAppStoreUrl, setAppleAppStoreUrl] = useState(DEFAULT_APPLE_URL);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const loadLinks = async () => {
    setLoading(true);
    try {
      const s = await adminFetch<any>('/admin/runtime-settings');
      setGooglePlayStoreUrl(s?.googlePlayStoreUrl || DEFAULT_PLAY_URL);
      setAppleAppStoreUrl(s?.appleAppStoreUrl || DEFAULT_APPLE_URL);
      setLastUpdated(s?.updatedAtUtc || null);
    } catch (err: any) {
      onBanner(err.message || 'Unable to load mobile app store links.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLinks();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated = await adminFetch<any>('/admin/mobile-app-links', {
      method: 'PUT',
      body: JSON.stringify({
        googlePlayStoreUrl: googlePlayStoreUrl.trim(),
        appleAppStoreUrl: appleAppStoreUrl.trim(),
      }),
    });
    setGooglePlayStoreUrl(updated?.googlePlayStoreUrl || googlePlayStoreUrl.trim());
    setAppleAppStoreUrl(updated?.appleAppStoreUrl || appleAppStoreUrl.trim());
    setLastUpdated(updated?.updatedAtUtc || new Date().toISOString());
    onBanner(
      'Saved Google Play Store and Apple App Store installation links. All outgoing emails now include these links.'
    );
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-[#E2E7E4] p-8 text-xs text-[#65716B]">
        Loading Android &amp; iOS mobile app store links…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-[#123D32] text-white rounded-3xl p-6 sm:p-7 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-xs font-extrabold uppercase tracking-wider text-[#6EE7B7]">
            <Smartphone className="w-4 h-4" /> Mobile App Store Installation Links
          </div>
          <h2 className="text-xl font-extrabold">
            Android (Google Play) &amp; Apple (App Store) Email Links
          </h2>
          <p className="text-xs text-emerald-100/90 leading-relaxed">
            Configure the official Google Play Store and Apple App Store installation URLs embedded
            automatically across <strong>all 18 outgoing Oga-Landlord HTML emails</strong> — including
            tenancy creation invitations, OTP verifications, receipts, and notifications.
          </p>
        </div>
        {lastUpdated && (
          <div className="text-[11px] text-emerald-200 bg-white/10 rounded-xl px-3.5 py-2">
            Last saved: <strong>{new Date(lastUpdated).toLocaleString()}</strong>
          </div>
        )}
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-5 text-xs"
        >
          <div className="pb-3 border-b border-[#E2E7E4]">
            <h3 className="font-bold text-base text-[#17211D] flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#16845B]" /> Store Installation URLs
            </h3>
            <p className="text-[#65716B] mt-0.5">
              Changes take effect immediately for every new email dispatched by the platform.
            </p>
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="font-bold text-[#123D32] uppercase tracking-wider">
                  Android — Google Play Store Link
                </label>
                <a
                  href={googlePlayStoreUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#16845B] hover:underline"
                >
                  Test Link <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <input
                required
                type="url"
                value={googlePlayStoreUrl}
                onChange={(e) => setGooglePlayStoreUrl(e.target.value)}
                placeholder="https://play.google.com/store/apps/details?id=ng.ogalandlord.app"
                className="w-full rounded-xl bg-white border border-[#D8DFDC] focus:border-[#16845B] outline-none px-3.5 py-2.5 text-xs font-mono"
              />
            </div>

            <div className="rounded-2xl bg-[#F6F7F3] border border-[#E2E7E4] p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="font-bold text-[#123D32] uppercase tracking-wider">
                  iOS (iPhone / iPad) — Apple App Store Link
                </label>
                <a
                  href={appleAppStoreUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#16845B] hover:underline"
                >
                  Test Link <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <input
                required
                type="url"
                value={appleAppStoreUrl}
                onChange={(e) => setAppleAppStoreUrl(e.target.value)}
                placeholder="https://apps.apple.com/app/ogalandlord/id6730000000"
                className="w-full rounded-xl bg-white border border-[#D8DFDC] focus:border-[#16845B] outline-none px-3.5 py-2.5 text-xs font-mono"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <ActionButton type="submit" variant="primary" loadingText="Saving Links…">
              <CheckCircle2 className="w-4 h-4 mr-1.5 inline" /> Save Play Store &amp; App Store Links
            </ActionButton>
          </div>
        </form>

        {/* Live Email Badge Preview */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E2E7E4] p-6 space-y-4 text-xs">
          <div>
            <h3 className="font-bold text-base text-[#17211D]">Live Outgoing Email Badge Preview</h3>
            <p className="text-[#65716B] mt-0.5">
              Rendered at the bottom of every platform email and inside tenancy invitation emails:
            </p>
          </div>

          <div className="rounded-2xl bg-[#FAFBF9] border border-[#E2E7E4] p-5 space-y-3">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#123D32]">
              Install the Oga-Landlord Mobile App (Android &amp; iOS)
            </div>
            <p className="text-[#4A5550] text-xs leading-relaxed">
              Manage tenancies, view agreements, receive instant alerts, and activate landlord
              invitation codes on the go:
            </p>
            <div className="pt-1">
              <MobileAppStoreBadges
                googlePlayUrl={googlePlayStoreUrl}
                appleAppStoreUrl={appleAppStoreUrl}
                variant="dark"
                size="sm"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
