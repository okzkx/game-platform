import React from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

export const IconCube: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M8 1.6L13.5 4.7V11.3L8 14.4L2.5 11.3V4.7L8 1.6Z"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinejoin="round"
    />
    <path d="M8 8V14.4M8 8L13.5 4.7M8 8L2.5 4.7" stroke="currentColor" strokeWidth="1.25" />
  </svg>
);

export const IconSidebar: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <rect x="1.5" y="2.5" width="13" height="11" rx="2" stroke="currentColor" strokeWidth="1.3" />
    <line x1="6" y1="2.5" x2="6" y2="13.5" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

export const IconGamepad: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M3.4 4.8h9.2c1.2 0 2 1.1 1.8 2.4l-.6 3.5c-.2 1.1-1.3 1.7-2.2 1.1L10 10.6H6l-1.6 1.2c-.9.6-2 0-2.2-1.1l-.6-3.5c-.2-1.3.6-2.4 1.8-2.4Z"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
    <path d="M5.4 6.6v2.4M4.2 7.8h2.4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    <circle cx="10.8" cy="7.2" r="0.7" fill="currentColor" />
    <circle cx="12.2" cy="8.4" r="0.7" fill="currentColor" />
  </svg>
);

export const IconHall: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <rect x="2" y="2.2" width="5.2" height="5.2" rx="1.2" stroke="currentColor" strokeWidth="1.3" />
    <rect x="8.8" y="2.2" width="5.2" height="5.2" rx="1.2" stroke="currentColor" strokeWidth="1.3" />
    <rect x="2" y="8.8" width="5.2" height="5.2" rx="1.2" stroke="currentColor" strokeWidth="1.3" />
    <rect x="8.8" y="8.8" width="5.2" height="5.2" rx="1.2" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

export const IconTrophy: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M4.5 2.5h7v3.3c0 2-1.5 3.6-3.5 3.6S4.5 7.8 4.5 5.8V2.5Z"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
    <path
      d="M4.5 3.6H2.7c0 1.8.6 3.1 1.8 3.4M11.5 3.6h1.8c0 1.8-.6 3.1-1.8 3.4M8 9.4v3.4M5.4 13.3h5.2"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const IconActivity: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M1.5 8.5H4.2L6.1 3.2L9.4 12.8L11.5 8.5H14.5"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const IconManage: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <rect x="2" y="2.2" width="5" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.3" />
    <rect x="9" y="2.2" width="5" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.3" />
    <rect x="2" y="9" width="5" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.3" />
    <path d="M11.5 9.2v4.6M9.2 11.5h4.6" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
  </svg>
);

export const IconPlus: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M8 3V13M3 8H13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export const IconRefresh: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M13 8a5 5 0 1 1-1.4-3.5M13 2.8v2.6h-2.6"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const IconSearch: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <circle cx="7.2" cy="7.2" r="4.5" stroke="currentColor" strokeWidth="1.35" />
    <path d="M10.7 10.7L13.8 13.8" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
  </svg>
);

export const IconFolder: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M2 4.2C2 3.54 2.54 3 3.2 3H6.3L7.7 4.5H12.8C13.46 4.5 14 5.04 14 5.7V11.8C14 12.46 13.46 13 12.8 13H3.2C2.54 13 2 12.46 2 11.8V4.2Z"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
  </svg>
);

export const IconPin: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M5.5 2.5h5l-.8 4.2 2.3 2v1.3H4V8.7l2.3-2-.8-4.2ZM8 10v4"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const IconPinFilled: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" className={className}>
    <path d="M5.2 2.2h5.6l-.9 4.4 2.4 2.1v1.4H8.6V14H7.4v-3.9H3.7V8.7l2.4-2.1-.9-4.4Z" />
  </svg>
);

export const IconStar: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M8 2.2l1.8 3.6 4 .6-2.9 2.8.7 4L8 11.3 4.4 13.2l.7-4-2.9-2.8 4-.6L8 2.2Z"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinejoin="round"
    />
  </svg>
);

export const IconStarFilled: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" className={className}>
    <path d="M8 2l1.9 3.8 4.1.6-3 2.9.7 4.1L8 11.4 4.3 13.4l.7-4.1-3-2.9 4.1-.6L8 2Z" />
  </svg>
);

export const IconPlay: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" className={className}>
    <path d="M4.2 2.8L13 8L4.2 13.2V2.8Z" />
  </svg>
);

export const IconPause: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" className={className}>
    <rect x="3.5" y="3" width="3.2" height="10" rx="1" />
    <rect x="9.3" y="3" width="3.2" height="10" rx="1" />
  </svg>
);

export const IconStop: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" className={className}>
    <rect x="3.5" y="3.5" width="9" height="9" rx="1.5" />
  </svg>
);

export const IconVolume: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M2.5 6.2H5.2L8.8 3.2V12.8L5.2 9.8H2.5V6.2Z"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
    <path d="M11 5.6a3.4 3.4 0 0 1 0 4.8M12.8 4a5.6 5.6 0 0 1 0 8" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
  </svg>
);

export const IconMute: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M2.5 6.2H5.2L8.8 3.2V12.8L5.2 9.8H2.5V6.2Z"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
    <path d="M11 6L14 10M14 6L11 10" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
  </svg>
);

export const IconCamera: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M2.2 5.2C2.2 4.5 2.7 4 3.4 4H5.2L6.1 2.7H9.9L10.8 4H12.6C13.3 4 13.8 4.5 13.8 5.2V11.8C13.8 12.5 13.3 13 12.6 13H3.4C2.7 13 2.2 12.5 2.2 11.8V5.2Z"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
    <circle cx="8" cy="8.4" r="2.3" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

export const IconFullscreen: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M2.5 6V2.5H6M10 2.5H13.5V6M13.5 10V13.5H10M6 13.5H2.5V10"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const IconX: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path d="M4 4L12 12M12 4L4 12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);

export const IconSettings: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <circle cx="8" cy="8" r="2.2" stroke="currentColor" strokeWidth="1.3" />
    <path
      d="M8 2v1.6M8 12.4V14M2 8h1.6M12.4 8H14M3.7 3.7l1.1 1.1M11.2 11.2l1.1 1.1M12.3 3.7l-1.1 1.1M4.8 11.2l-1.1 1.1"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
    />
  </svg>
);

export const IconWinMinimize: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg width={size} height={size} viewBox="0 0 12 12" fill="none" className={className}>
    <line x1="2" y1="6.5" x2="10" y2="6.5" stroke="currentColor" strokeWidth="1.15" />
  </svg>
);

export const IconWinMaximize: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg width={size} height={size} viewBox="0 0 12 12" fill="none" className={className}>
    <rect x="2.2" y="2.2" width="7.6" height="7.6" stroke="currentColor" strokeWidth="1.15" />
  </svg>
);

export const IconWinRestore: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg width={size} height={size} viewBox="0 0 12 12" fill="none" className={className}>
    <rect x="2" y="3.6" width="6.4" height="6.4" stroke="currentColor" strokeWidth="1.15" />
    <path d="M3.8 3.6V2H10v6.2H8.4" stroke="currentColor" strokeWidth="1.15" />
  </svg>
);

export const IconWinClose: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg width={size} height={size} viewBox="0 0 12 12" fill="none" className={className}>
    <path d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5" stroke="currentColor" strokeWidth="1.15" />
  </svg>
);

export const IconSort: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M2.5 4.5H13.5M4.5 8H11.5M6.5 11.5H9.5"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
    />
  </svg>
);

export const IconCheck: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M3.2 8.4L6.4 11.5L12.8 4.8"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const IconBook: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M3 2.75h7.2a2.3 2.3 0 0 1 2.3 2.3v8.2H5.1A2.1 2.1 0 0 0 3 14.2V2.75Z"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
    <path d="M5.6 5.8h4.5M5.6 8.4h3.6" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
  </svg>
);

export const IconArrowLeft: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M12.5 8H3.8M7.3 4.3L3.6 8l3.7 3.7"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const IconTrash: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M3 4.4h10M6 4.4V3.1c0-.5.4-.9.9-.9h2.2c.5 0 .9.4.9.9v1.3M4.4 4.4l.7 8.4c.1.6.5 1 1.1 1h3.6c.6 0 1-.4 1.1-1l.7-8.4"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const IconDesign: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M2.6 3.2c0-.66.54-1.2 1.2-1.2h6.6l3 3v7.8c0 .66-.54 1.2-1.2 1.2H3.8c-.66 0-1.2-.54-1.2-1.2V3.2Z"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
    <path d="M10.2 2v3.2h3.2" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
    <path
      d="M5.2 7.6h5.6M5.2 10.4h3.8"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
    />
  </svg>
);

export const IconCopy: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <rect x="5.4" y="5.4" width="8" height="8" rx="1.4" stroke="currentColor" strokeWidth="1.25" />
    <path
      d="M10.6 5.4V3.8c0-.77-.63-1.4-1.4-1.4H3.8c-.77 0-1.4.63-1.4 1.4v5.4c0 .77.63 1.4 1.4 1.4h1.6"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
    />
  </svg>
);

export const IconLink: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M6.6 9.4l2.8-2.8M5.4 6.8L4 8.2a2.6 2.6 0 0 0 3.7 3.7l1.4-1.4M10.6 9.2L12 7.8a2.6 2.6 0 0 0-3.7-3.7L6.9 5.5"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const IconSpark: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className}>
    <path
      d="M8 1.8l1.4 4.2 4.2 1.4-4.2 1.4L8 13l-1.4-4.2-4.2-1.4 4.2-1.4L8 1.8Z"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinejoin="round"
    />
  </svg>
);
