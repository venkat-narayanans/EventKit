'use client';

/*
MIT License

Copyright (c) 2026 Meta Platforms, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ThemeMode = 'light' | 'dark';

export interface AstryxThemeTokens {
  name: string;
}

export const neutralTheme: AstryxThemeTokens = {
  name: 'neutral',
};

const ThemeModeContext = React.createContext<ThemeMode>('light');

export interface ThemeProps {
  theme?: AstryxThemeTokens;
  mode?: ThemeMode;
  children: React.ReactNode;
  className?: string;
}

export function Theme({ mode = 'light', children, className }: ThemeProps) {
  return (
    <ThemeModeContext.Provider value={mode}>
      <div
        data-theme-mode={mode}
        className={cn(mode === 'dark' ? 'dark text-slate-100' : 'text-slate-900', className)}>
        {children}
      </div>
    </ThemeModeContext.Provider>
  );
}

interface SideNavContextValue {
  depth: number;
}

const SideNavDepthContext = React.createContext<SideNavContextValue>({ depth: 0 });

export type SideNavIconInput =
  | React.ComponentType<React.SVGProps<SVGSVGElement> & { className?: string }>
  | React.ReactNode;

function renderSideNavIcon(
  icon: SideNavIconInput | undefined,
  isSelected: boolean,
): React.ReactNode {
  if (!icon) return null;

  if (React.isValidElement(icon)) {
    return icon;
  }

  if (typeof icon === 'function' || (typeof icon === 'object' && icon !== null && '$$typeof' in icon)) {
    const IconComponent = icon as React.ComponentType<
      React.SVGProps<SVGSVGElement> & { className?: string }
    >;
    return (
      <IconComponent
        aria-hidden="true"
        className={cn(
          'h-[18px] w-[18px] shrink-0 transition-colors',
          isSelected
            ? 'text-slate-950 dark:text-white'
            : 'text-slate-500 group-hover:text-slate-800 dark:text-slate-400 dark:group-hover:text-slate-200',
        )}
      />
    );
  }

  return icon;
}

export interface SideNavHeadingProps {
  children: React.ReactNode;
  className?: string;
  id?: string;
}

export function SideNavHeading({ children, className, id }: SideNavHeadingProps) {
  return (
    <div
      id={id}
      className={cn(
        'px-3 pb-1.5 pt-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400 dark:text-slate-500 select-none',
        className,
      )}>
      {children}
    </div>
  );
}

export interface SideNavProps {
  children: React.ReactNode;
  header?: React.ReactNode;
  topContent?: React.ReactNode;
  footer?: React.ReactNode;
  footerIcons?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  'aria-label'?: string;
}

export function SideNav({
  children,
  header,
  topContent,
  footer,
  footerIcons,
  className,
  style,
  'aria-label': ariaLabel = 'Primary navigation',
}: SideNavProps) {
  const mode = React.useContext(ThemeModeContext);

  return (
    <nav
      aria-label={ariaLabel}
      style={style}
      className={cn(
        'flex w-full flex-col rounded-2xl border p-2.5 transition-colors',
        mode === 'dark'
          ? 'border-white/10 bg-[#111114] text-slate-100'
          : 'border-slate-200/80 bg-white text-slate-900 shadow-sm',
        className,
      )}>
      {header ? (
        <div className="mb-2 border-b border-slate-100 px-1.5 pb-2.5 dark:border-white/10">
          {header}
        </div>
      ) : null}

      {topContent ? <div className="mb-2 px-1">{topContent}</div> : null}

      <div className="flex flex-1 flex-col gap-3">{children}</div>

      {footer || footerIcons ? (
        <div className="mt-3 border-t border-slate-100 pt-2.5 dark:border-white/10">
          {footer ? <div className="px-1">{footer}</div> : null}
          {footerIcons ? (
            <div className="mt-1.5 flex items-center gap-1.5 px-2">{footerIcons}</div>
          ) : null}
        </div>
      ) : null}
    </nav>
  );
}

export interface SideNavSectionProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  endContent?: React.ReactNode;
  isHeaderHidden?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export function SideNavSection({
  title,
  subtitle,
  children,
  endContent,
  isHeaderHidden = false,
  className,
  style,
}: SideNavSectionProps) {
  const headingId = React.useId();

  return (
    <section
      role="group"
      aria-labelledby={isHeaderHidden ? undefined : headingId}
      aria-label={isHeaderHidden ? title : undefined}
      style={style}
      className={cn('flex flex-col gap-0.5', className)}>
      {!isHeaderHidden ? (
        <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-1.5">
          <div className="min-w-0">
            <h3
              id={headingId}
              className="truncate text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400 dark:text-slate-500">
              {title}
            </h3>
            {subtitle ? (
              <p className="truncate text-[11px] text-slate-400 dark:text-slate-500">
                {subtitle}
              </p>
            ) : null}
          </div>
          {endContent ? <div className="shrink-0">{endContent}</div> : null}
        </div>
      ) : null}
      <div className="flex flex-col gap-0.5">{children}</div>
    </section>
  );
}

export interface SideNavItemProps {
  label: string;
  icon?: SideNavIconInput;
  selectedIcon?: SideNavIconInput;
  isSelected?: boolean;
  isDisabled?: boolean;
  href?: string;
  onClick?: (event: React.MouseEvent<HTMLElement>) => void;
  endContent?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  defaultOpen?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export function SideNavItem({
  label,
  icon,
  selectedIcon,
  isSelected = false,
  isDisabled = false,
  href,
  onClick,
  endContent,
  actions,
  children,
  defaultOpen = false,
  className,
  style,
}: SideNavItemProps) {
  const { depth } = React.useContext(SideNavDepthContext);
  const [isOpen, setIsOpen] = React.useState(defaultOpen || isSelected);
  const hasChildren = React.Children.count(children) > 0;
  const activeIcon = isSelected && selectedIcon ? selectedIcon : icon;

  const baseClasses = cn(
    'group relative flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13.5px] leading-5 transition-colors outline-none',
    'focus-visible:ring-2 focus-visible:ring-slate-900/20 dark:focus-visible:ring-white/25',
    depth > 0 && 'pl-8 text-[13px]',
    isDisabled
      ? 'cursor-not-allowed opacity-45 text-slate-400'
      : isSelected
        ? 'bg-slate-900/[0.06] font-semibold text-slate-950 dark:bg-white/10 dark:text-white'
        : 'font-medium text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/[0.06] dark:hover:text-white',
    className,
  );

  const handleClick = (event: React.MouseEvent<HTMLElement>) => {
    if (isDisabled) {
      event.preventDefault();
      return;
    }
    if (hasChildren) {
      setIsOpen((prev) => !prev);
    }
    onClick?.(event);
  };

  const innerContent = (
    <>
      {activeIcon ? (
        <span className="flex h-5 w-5 shrink-0 items-center justify-center">
          {renderSideNavIcon(activeIcon, isSelected)}
        </span>
      ) : null}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {endContent ? <span className="shrink-0">{endContent}</span> : null}
      {actions ? (
        <span
          className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
          onClick={(e) => e.stopPropagation()}>
          {actions}
        </span>
      ) : null}
      {hasChildren ? (
        <ChevronRight
          aria-hidden="true"
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150',
            isOpen && 'rotate-90 text-slate-600 dark:text-slate-300',
          )}
        />
      ) : null}
    </>
  );

  return (
    <div className="flex flex-col">
      {href ? (
        <a
          href={isDisabled ? undefined : href}
          aria-current={isSelected ? 'page' : undefined}
          aria-disabled={isDisabled || undefined}
          onClick={handleClick}
          style={style}
          className={baseClasses}>
          {innerContent}
        </a>
      ) : (
        <button
          type="button"
          disabled={isDisabled}
          aria-current={isSelected ? 'page' : undefined}
          aria-expanded={hasChildren ? isOpen : undefined}
          onClick={handleClick}
          style={style}
          className={baseClasses}>
          {innerContent}
        </button>
      )}

      {hasChildren && isOpen ? (
        <SideNavDepthContext.Provider value={{ depth: depth + 1 }}>
          <div className="mt-0.5 flex flex-col gap-0.5">{children}</div>
        </SideNavDepthContext.Provider>
      ) : null}
    </div>
  );
}

export default SideNavSection;
