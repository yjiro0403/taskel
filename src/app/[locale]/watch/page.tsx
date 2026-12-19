'use client';

import { useLocale } from 'next-intl';

import SettingsLayout from '@/components/SettingsLayout';
import WatchPairingSection from '@/components/settings/WatchPairingSection';

export default function WatchPairingPage() {
    const locale = useLocale();
    const isEn = locale === 'en';

    return (
        <SettingsLayout>
            <div className="space-y-6">
                <div>
                    <h2 className="text-xl font-bold text-gray-900 mb-1">
                        {isEn ? 'Pair Pixel Watch' : 'Pixel Watch との連携'}
                    </h2>
                    <p className="text-sm text-gray-500">
                        {isEn
                            ? 'Enter the code displayed on your watch to connect it to Taskel.'
                            : '腕時計に表示されたコードを入力して、Taskel と連携します。'}
                    </p>
                </div>
                <WatchPairingSection />
            </div>
        </SettingsLayout>
    );
}
