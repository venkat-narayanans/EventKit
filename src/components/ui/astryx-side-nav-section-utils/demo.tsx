'use client';

/* Copyright (c) 2026 Meta Platforms, Inc. See the MIT notice in astryx-side-nav-section.tsx. */

import '@/components/ui/astryx-side-nav-section-utils/astryx-preview.css';
import { useSyncExternalStore } from 'react';
import { BarChart3, Home, Settings, User } from 'lucide-react';
import {
  neutralTheme,
  SideNav,
  SideNavItem,
  SideNavSection,
  Theme,
} from '@/components/ui/astryx-side-nav-section';

function OfficialSample() {
  return (
    <SideNav>
      <SideNavSection title="Overview">
        <SideNavItem label="Dashboard" icon={Home} isSelected href="#" />
        <SideNavItem label="Analytics" icon={BarChart3} href="#" />
      </SideNavSection>
      <SideNavSection title="Account">
        <SideNavItem label="Profile" icon={User} href="#" />
        <SideNavItem label="Settings" icon={Settings} href="#" />
      </SideNavSection>
    </SideNav>
  );
}

function readPreviewMode() {
  if (typeof document === 'undefined') return 'light' as const;
  const { classList } = document.documentElement;
  return classList.contains('dark') ? ('dark' as const) : ('light' as const);
}

function subscribeToPreviewMode(callback: () => void) {
  if (typeof document === 'undefined') return () => {};
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class'],
  });
  return () => observer.disconnect();
}

export default function Demo() {
  const mode = useSyncExternalStore(
    subscribeToPreviewMode,
    readPreviewMode,
    () => 'light' as const,
  );

  return (
    <Theme theme={neutralTheme} mode={mode}>
      <div className="astryx-demo">
        <div className="astryx-demo-content" data-centered style={{ maxWidth: 285 }}>
          <OfficialSample />
        </div>
      </div>
    </Theme>
  );
}
