export interface AppIconSpec {
  id: string;
  label: string;
  bg: string;
  fg: string;
  /** SVG inner markup on a 24x24 viewBox using {fg} and {bg} */
  shape: string;
}

const APP_ICON_SPECS: Array<{keywords: string[]; spec: AppIconSpec}> = [
  {
    keywords: ['plex'],
    spec: {
      id: 'plex',
      label: 'Plex',
      bg: '#1F1F23',
      fg: '#E5A00D',
      shape: '<polygon points="7,4 14,4 19,12 14,20 7,20 12,12" fill="#E5A00D"/>',
    },
  },
  {
    keywords: ['jellyfin'],
    spec: {
      id: 'jellyfin',
      label: 'Jellyfin',
      bg: '#0D1326',
      fg: '#AA5CC3',
      shape:
        '<path d="M12 3c-2.8 0-8.2 10.6-7 13.8C6 19.6 18 19.6 19 16.8 20.2 13.6 14.8 3 12 3z" fill="#00A4DC"/><path d="M12 8.2c-1.4 0-4.1 5.3-3.5 6.9.5 1.4 6.5 1.4 7 0 .6-1.6-2.1-6.9-3.5-6.9z" fill="#AA5CC3"/>',
    },
  },
  {
    keywords: ['emby'],
    spec: {
      id: 'emby',
      label: 'Emby',
      bg: '#102418',
      fg: '#52B54B',
      shape:
        '<path d="M12 3l8 9-8 9-8-9 8-9z" fill="#52B54B"/><polygon points="10,8.5 16.5,12 10,15.5" fill="#FFFFFF"/>',
    },
  },
  {
    keywords: ['immich'],
    spec: {
      id: 'immich',
      label: 'Immich',
      bg: '#14192E',
      fg: '#4250AF',
      shape:
        '<circle cx="12" cy="7" r="3" fill="#FA624D"/><circle cx="17" cy="12" r="3" fill="#FFB400"/><circle cx="12" cy="17" r="3" fill="#4250AF"/><circle cx="7" cy="12" r="3" fill="#1E88E5"/>',
    },
  },
  {
    keywords: ['homeassistant', 'home-assistant', 'hass'],
    spec: {
      id: 'homeassistant',
      label: 'Home Assistant',
      bg: '#08263A',
      fg: '#18BCF2',
      shape:
        '<path d="M12 3L3 11h2.5v9h13v-9H21L12 3z" fill="#18BCF2"/><circle cx="12" cy="14" r="1.6" fill="#FFFFFF"/><path d="M12 14v5M12 15.5l-2.5-2M12 15.5l2.5-2" stroke="#FFFFFF" stroke-width="1.5" stroke-linecap="round"/>',
    },
  },
  {
    keywords: ['pihole', 'pi-hole'],
    spec: {
      id: 'pihole',
      label: 'Pi-hole',
      bg: '#2A0F14',
      fg: '#F60D1A',
      shape:
        '<circle cx="12" cy="13" r="6.5" fill="#F60D1A"/><path d="M12 4c2.2 0 3.8 1.3 4.2 3-2 .4-3.6-.6-4.2-3z" fill="#34D399"/><circle cx="12" cy="13" r="2.2" fill="#FFFFFF"/>',
    },
  },
  {
    keywords: ['adguard'],
    spec: {
      id: 'adguard',
      label: 'AdGuard',
      bg: '#0B241E',
      fg: '#68BC71',
      shape:
        '<path d="M12 3c4.5 0 7.5 1.3 7.5 1.3v6.5c0 5-3.4 8.5-7.5 10.2-4.1-1.7-7.5-5.2-7.5-10.2V4.3S7.5 3 12 3z" fill="#68BC71"/><path d="M8.5 12.2l2.3 2.5 4.8-5" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    },
  },
  {
    keywords: ['radarr'],
    spec: {
      id: 'radarr',
      label: 'Radarr',
      bg: '#291E0B',
      fg: '#FFC230',
      shape:
        '<circle cx="12" cy="12" r="8" fill="#FFC230"/><polygon points="10,8.5 16.5,12 10,15.5" fill="#18181B"/>',
    },
  },
  {
    keywords: ['sonarr'],
    spec: {
      id: 'sonarr',
      label: 'Sonarr',
      bg: '#0D2234',
      fg: '#35C5F4',
      shape:
        '<rect x="4" y="6" width="16" height="11" rx="2.2" fill="none" stroke="#35C5F4" stroke-width="2.2"/><path d="M9 19h6M9 4l3 2 3-2" stroke="#35C5F4" stroke-width="1.8" stroke-linecap="round"/>',
    },
  },
  {
    keywords: ['lidarr'],
    spec: {
      id: 'lidarr',
      label: 'Lidarr',
      bg: '#0B2518',
      fg: '#22C55E',
      shape:
        '<path d="M15 5v10.5a2.5 2.5 0 1 1-1.8-2.4V7.5l-5 1.3v7.7a2.5 2.5 0 1 1-1.8-2.4V6.8L15 5z" fill="#22C55E"/>',
    },
  },
  {
    keywords: ['prowlarr'],
    spec: {
      id: 'prowlarr',
      label: 'Prowlarr',
      bg: '#2A180E',
      fg: '#FB923C',
      shape:
        '<circle cx="10.5" cy="10.5" r="5" fill="none" stroke="#FB923C" stroke-width="2.3"/><path d="M14.3 14.3l4.7 4.7" stroke="#FB923C" stroke-width="2.5" stroke-linecap="round"/>',
    },
  },
  {
    keywords: ['bazarr'],
    spec: {
      id: 'bazarr',
      label: 'Bazarr',
      bg: '#1E1633',
      fg: '#A78BFA',
      shape:
        '<rect x="4" y="6" width="16" height="12" rx="2" fill="#A78BFA"/><path d="M7.5 11h9M7.5 14.5h6" stroke="#1E1633" stroke-width="2" stroke-linecap="round"/>',
    },
  },
  {
    keywords: ['overseerr', 'jellyseerr'],
    spec: {
      id: 'overseerr',
      label: 'Overseerr',
      bg: '#191836',
      fg: '#818CF8',
      shape:
        '<circle cx="12" cy="12" r="7.5" fill="none" stroke="#818CF8" stroke-width="2.2"/><polygon points="10.2,8.8 15.8,12 10.2,15.2" fill="#C7D2FE"/>',
    },
  },
  {
    keywords: ['tautulli'],
    spec: {
      id: 'tautulli',
      label: 'Tautulli',
      bg: '#271E0B',
      fg: '#EBAF00',
      shape:
        '<path d="M5 17V9m4.5 8V6m4.5 11v-5m4.5 5V8" stroke="#EBAF00" stroke-width="2.5" stroke-linecap="round"/>',
    },
  },
  {
    keywords: ['qbittorrent'],
    spec: {
      id: 'qbittorrent',
      label: 'qBittorrent',
      bg: '#0E233A',
      fg: '#38BDF8',
      shape:
        '<circle cx="12" cy="12" r="8" fill="#2563EB"/><path d="M12 7v8m0 0l-3-3m3 3l3-3" fill="none" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
    },
  },
  {
    keywords: ['sabnzbd', 'nzbget'],
    spec: {
      id: 'sabnzbd',
      label: 'SABnzbd',
      bg: '#2A2008',
      fg: '#FACC15',
      shape:
        '<path d="M7 5h10v6h3l-8 8-8-8h3V5z" fill="#FACC15"/>',
    },
  },
  {
    keywords: ['transmission', 'deluge'],
    spec: {
      id: 'transmission',
      label: 'Torrent',
      bg: '#2B1115',
      fg: '#EF4444',
      shape:
        '<rect x="6" y="4" width="12" height="5" rx="1.5" fill="#EF4444"/><path d="M12 9v10m0 0l-3.5-3.5M12 19l3.5-3.5" fill="none" stroke="#FCA5A5" stroke-width="2.2" stroke-linecap="round"/>',
    },
  },
  {
    keywords: ['nextcloud'],
    spec: {
      id: 'nextcloud',
      label: 'Nextcloud',
      bg: '#0B2336',
      fg: '#0082C9',
      shape:
        '<circle cx="6.2" cy="12" r="2.7" fill="none" stroke="#38BDF8" stroke-width="1.8"/><circle cx="17.8" cy="12" r="2.7" fill="none" stroke="#38BDF8" stroke-width="1.8"/><circle cx="12" cy="12" r="3.8" fill="none" stroke="#FFFFFF" stroke-width="2.2"/>',
    },
  },
  {
    keywords: ['vaultwarden', 'bitwarden'],
    spec: {
      id: 'vaultwarden',
      label: 'Vaultwarden',
      bg: '#0E1F38',
      fg: '#175DDC',
      shape:
        '<path d="M5 5h14v7.5c0 4.5-3.2 7.5-7 8.8-3.8-1.3-7-4.3-7-8.8V5z" fill="#3B82F6"/><path d="M12 7v11" stroke="#FFFFFF" stroke-width="2.2"/>',
    },
  },
  {
    keywords: ['portainer'],
    spec: {
      id: 'portainer',
      label: 'Portainer',
      bg: '#0B2430',
      fg: '#13BEF9',
      shape:
        '<rect x="5" y="13" width="14" height="5" rx="1" fill="#13BEF9"/><rect x="7" y="7" width="4" height="4" fill="#38BDF8"/><rect x="13" y="7" width="4" height="4" fill="#38BDF8"/>',
    },
  },
  {
    keywords: ['traefik'],
    spec: {
      id: 'traefik',
      label: 'Traefik',
      bg: '#0A242B',
      fg: '#24A1C1',
      shape:
        '<circle cx="12" cy="12" r="7.5" fill="none" stroke="#24A1C1" stroke-width="2.2"/><path d="M8 15l4-6 4 6M12 5v4" stroke="#67E8F9" stroke-width="2" stroke-linecap="round"/>',
    },
  },
  {
    keywords: ['nginx'],
    spec: {
      id: 'nginx',
      label: 'Nginx',
      bg: '#0B2414',
      fg: '#009639',
      shape:
        '<polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5" fill="#009639"/><path d="M9 16V8l6 8V8" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    },
  },
  {
    keywords: ['caddy'],
    spec: {
      id: 'caddy',
      label: 'Caddy',
      bg: '#0D2329',
      fg: '#22C55E',
      shape:
        '<rect x="6" y="11" width="12" height="8" rx="2" fill="#22C55E"/><path d="M8.5 11V8.5a3.5 3.5 0 0 1 7 0V11" fill="none" stroke="#86EFAC" stroke-width="2"/>',
    },
  },
  {
    keywords: ['grafana'],
    spec: {
      id: 'grafana',
      label: 'Grafana',
      bg: '#2A160B',
      fg: '#F46800',
      shape:
        '<circle cx="12" cy="12" r="7" fill="none" stroke="#F46800" stroke-width="2.4"/><circle cx="12" cy="12" r="2.8" fill="#FACC15"/>',
    },
  },
  {
    keywords: ['prometheus'],
    spec: {
      id: 'prometheus',
      label: 'Prometheus',
      bg: '#2B130F',
      fg: '#E6522C',
      shape:
        '<circle cx="12" cy="12" r="8" fill="#E6522C"/><path d="M8 16h8M12 6c2 2.2 2.5 4.2 1.2 6-1.3-1.4-2.5-1.2-2.4-2.8-1.5 1.3-1.8 3.2-.6 4.8h3.6c1.5-2 1.1-5.8-1.8-8z" fill="#FFFFFF"/>',
    },
  },
  {
    keywords: ['frigate'],
    spec: {
      id: 'frigate',
      label: 'Frigate',
      bg: '#0D2033',
      fg: '#38BDF8',
      shape:
        '<path d="M4 10h12l4-3v9l-4-3H4z" fill="#38BDF8"/><circle cx="9.5" cy="11.5" r="1.6" fill="#0D2033"/>',
    },
  },
  {
    keywords: ['scrypted'],
    spec: {
      id: 'scrypted',
      label: 'Scrypted',
      bg: '#1A1333',
      fg: '#8B5CF6',
      shape:
        '<circle cx="12" cy="12" r="7" fill="#8B5CF6"/><circle cx="12" cy="12" r="3" fill="#FFFFFF"/>',
    },
  },
  {
    keywords: ['mariadb', 'mysql'],
    spec: {
      id: 'mariadb',
      label: 'Database',
      bg: '#102130',
      fg: '#60A5FA',
      shape:
        '<ellipse cx="12" cy="6.5" rx="6.5" ry="2.5" fill="#60A5FA"/><path d="M5.5 6.5v10c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5v-10" fill="none" stroke="#60A5FA" stroke-width="1.8"/><path d="M5.5 11.5c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5" fill="none" stroke="#93C5FD" stroke-width="1.4"/>',
    },
  },
  {
    keywords: ['postgres', 'postgresql'],
    spec: {
      id: 'postgres',
      label: 'PostgreSQL',
      bg: '#0E2034',
      fg: '#336791',
      shape:
        '<ellipse cx="12" cy="6.5" rx="6.5" ry="2.5" fill="#60A5FA"/><path d="M5.5 6.5v10c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5v-10" fill="none" stroke="#60A5FA" stroke-width="1.8"/><circle cx="12" cy="13.5" r="1.8" fill="#FFFFFF"/>',
    },
  },
  {
    keywords: ['redis', 'valkey'],
    spec: {
      id: 'redis',
      label: 'Redis',
      bg: '#2E1012',
      fg: '#DC382D',
      shape:
        '<polygon points="12,4 20,8 12,12 4,8" fill="#EF4444"/><polygon points="4,12 12,16 20,12 12,13.8" fill="#FCA5A5"/><polygon points="4,16 12,20 20,16 12,17.8" fill="#EF4444"/>',
    },
  },
  {
    keywords: ['mosquitto', 'mqtt', 'emqx'],
    spec: {
      id: 'mqtt',
      label: 'MQTT',
      bg: '#1C112B',
      fg: '#C084FC',
      shape:
        '<path d="M5 18a11 11 0 0 1 11-11M5 13.5a6.5 6.5 0 0 1 6.5-6.5" fill="none" stroke="#C084FC" stroke-width="2.2" stroke-linecap="round"/><circle cx="6.5" cy="17.5" r="2" fill="#FFFFFF"/>',
    },
  },
  {
    keywords: ['zigbee2mqtt', 'zigbee'],
    spec: {
      id: 'zigbee2mqtt',
      label: 'Zigbee2MQTT',
      bg: '#2A1D09',
      fg: '#F59E0B',
      shape:
        '<circle cx="12" cy="12" r="7.5" fill="none" stroke="#F59E0B" stroke-width="2"/><path d="M8.5 8.5h7l-7 7h7" fill="none" stroke="#FDE68A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    },
  },
  {
    keywords: ['unifi'],
    spec: {
      id: 'unifi',
      label: 'UniFi',
      bg: '#09223B',
      fg: '#006FFF',
      shape:
        '<path d="M7 6v7a5 5 0 0 0 10 0V6" fill="none" stroke="#38BDF8" stroke-width="3" stroke-linecap="round"/>',
    },
  },
  {
    keywords: ['wireguard', 'tailscale', 'headscale', 'gluetun'],
    spec: {
      id: 'vpn',
      label: 'VPN / Tunnel',
      bg: '#0E242B',
      fg: '#2DD4BF',
      shape:
        '<path d="M12 3l7 3v5c0 4.6-3 8.5-7 10-4-1.5-7-5.4-7-10V6l7-3z" fill="none" stroke="#2DD4BF" stroke-width="2"/><circle cx="12" cy="12" r="2.2" fill="#2DD4BF"/>',
    },
  },
  {
    keywords: ['cloudflared', 'cloudflare'],
    spec: {
      id: 'cloudflared',
      label: 'Cloudflare',
      bg: '#2B1709',
      fg: '#F38020',
      shape:
        '<path d="M7.5 16h9.5a3 3 0 0 0 .5-5.9A4.5 4.5 0 0 0 9 9.5a3.5 3.5 0 0 0-1.5 6.5z" fill="#F38020"/>',
    },
  },
  {
    keywords: ['duplicati', 'kopia', 'restic', 'borg'],
    spec: {
      id: 'backup',
      label: 'Backup',
      bg: '#0E2133',
      fg: '#60A5FA',
      shape:
        '<path d="M12 4a8 8 0 1 1-7.5 5.3" fill="none" stroke="#60A5FA" stroke-width="2.2" stroke-linecap="round"/><polyline points="4,4 4,9.5 9.5,9.5" fill="none" stroke="#60A5FA" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
    },
  },
  {
    keywords: ['syncthing'],
    spec: {
      id: 'syncthing',
      label: 'Syncthing',
      bg: '#0B2336',
      fg: '#0891B2',
      shape:
        '<circle cx="12" cy="12" r="7.5" fill="none" stroke="#38BDF8" stroke-width="2"/><circle cx="7.5" cy="9.5" r="1.8" fill="#FFFFFF"/><circle cx="16.5" cy="10.5" r="1.8" fill="#FFFFFF"/><circle cx="11.5" cy="16" r="1.8" fill="#FFFFFF"/><path d="M8.8 10l6.2.5M8.5 10.8l2.4 4.2M15.4 11.7l-3 3.4" stroke="#38BDF8" stroke-width="1.5"/>',
    },
  },
  {
    keywords: ['uptime-kuma', 'uptimekuma', 'kuma'],
    spec: {
      id: 'kuma',
      label: 'Uptime Kuma',
      bg: '#0B2416',
      fg: '#4ADE80',
      shape:
        '<circle cx="12" cy="12" r="8" fill="#22C55E"/><path d="M7.5 12.5h2.2l1.6-3.5 2 6 1.5-2.5h2" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    },
  },
  {
    keywords: ['paperless'],
    spec: {
      id: 'paperless',
      label: 'Paperless',
      bg: '#0B2419',
      fg: '#10B981',
      shape:
        '<path d="M7 4h7l4 4v12H7V4z" fill="#10B981"/><path d="M10 12h5M10 15.5h5" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/>',
    },
  },
  {
    keywords: ['authentik', 'authelia', 'keycloak'],
    spec: {
      id: 'auth',
      label: 'Identity',
      bg: '#2A140C',
      fg: '#FD4B2D',
      shape:
        '<circle cx="9.5" cy="12" r="3.5" fill="none" stroke="#FD4B2D" stroke-width="2.2"/><path d="M13 12h6.5M17.5 12v3" stroke="#FD4B2D" stroke-width="2.2" stroke-linecap="round"/>',
    },
  },
  {
    keywords: ['gitea', 'forgejo', 'gitlab'],
    spec: {
      id: 'git',
      label: 'Git Server',
      bg: '#102418',
      fg: '#609926',
      shape:
        '<circle cx="8" cy="7" r="2" fill="#4ADE80"/><circle cx="8" cy="17" r="2" fill="#4ADE80"/><circle cx="16" cy="12" r="2" fill="#4ADE80"/><path d="M8 9v6M10 8l4.5 3" stroke="#4ADE80" stroke-width="2"/>',
    },
  },
  {
    keywords: ['mealie', 'tandoor'],
    spec: {
      id: 'mealie',
      label: 'Mealie',
      bg: '#2A180D',
      fg: '#E58325',
      shape:
        '<path d="M7 11a5 5 0 0 1 10 0v6H7v-6z" fill="#E58325"/><path d="M6 17h12" stroke="#FDE68A" stroke-width="2" stroke-linecap="round"/>',
    },
  },
  {
    keywords: ['aster', 'aoostar'],
    spec: {
      id: 'aster',
      label: 'Aster Studio',
      bg: '#1E1608',
      fg: '#F59E0B',
      shape:
        '<polygon points="12,3 14.3,9.2 21,9.5 15.8,13.6 17.6,20 12,16.3 6.4,20 8.2,13.6 3,9.5 9.7,9.2" fill="#F59E0B"/>',
    },
  },
];

const iconDataUriCache = new Map<string, string | null>();

function toBase64Utf8(str: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf8').toString('base64');
  }
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function matchAppIconSpec(name: string, image?: string): AppIconSpec | null {
  const haystack = `${name || ''} ${image || ''}`.toLowerCase();
  if (!haystack.trim()) return null;
  for (const entry of APP_ICON_SPECS) {
    if (entry.keywords.some((kw) => haystack.includes(kw))) {
      return entry.spec;
    }
  }
  return null;
}

/**
 * Generates an inline SVG data URI for recognized popular self-hosted apps.
 * Returns null if unrecognized so callers fall back to the 2-letter monogram.
 */
export function resolveAppIconDataUri(name: string, image?: string): string | null {
  const cacheKey = `${name.toLowerCase()}|${(image || '').toLowerCase()}`;
  if (iconDataUriCache.has(cacheKey)) {
    return iconDataUriCache.get(cacheKey) ?? null;
  }

  const spec = matchAppIconSpec(name, image);
  if (!spec) {
    iconDataUriCache.set(cacheKey, null);
    return null;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24"><rect width="24" height="24" rx="5" fill="${spec.bg}"/>${spec.shape}</svg>`;
  const uri = `data:image/svg+xml;base64,${toBase64Utf8(svg)}`;
  if (iconDataUriCache.size > 200) iconDataUriCache.clear();
  iconDataUriCache.set(cacheKey, uri);
  return uri;
}
