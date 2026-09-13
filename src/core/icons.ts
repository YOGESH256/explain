// Keyword → Lucide icon name. Pure data, no Node imports (the web player bundles it).
// Icons come from lucide-static (ISC); the Node side reads the SVG file, the browser gets a data URI.

const MAP: Record<string, string> = {
  solar: 'sun', panel: 'sun', grid: 'network', transformer: 'zap', voltage: 'zap', plant: 'factory', factory: 'factory', nuclear: 'atom', gas: 'flame', coal: 'mountain',
  oil: 'droplets', led: 'lightbulb', bulb: 'lightbulb', thermostat: 'thermometer', dishwasher: 'utensils', fridge: 'refrigerator', bill: 'receipt', tax: 'receipt', vote: 'vote', election: 'vote',
  judge: 'gavel', court: 'gavel', police: 'shield', army: 'shield', game: 'gamepad-2', sport: 'trophy', football: 'trophy', run: 'footprints', gym: 'dumbbell', muscle: 'dumbbell',
  diet: 'apple', fruit: 'apple', vegetable: 'carrot', bread: 'wheat', rice: 'wheat', farm: 'tractor', cow: 'beef', milk: 'milk', egg: 'egg', bee: 'bug',
  flower: 'flower', garden: 'flower', river: 'waves', lake: 'waves', desert: 'sun', volcano: 'flame', earthquake: 'activity', storm: 'cloud-lightning', lightning: 'zap', rainbow: 'rainbow',
  space: 'rocket', galaxy: 'sparkles', telescope: 'telescope', history: 'hourglass', ancient: 'landmark', king: 'crown', queen: 'crown', war: 'swords', peace: 'handshake',
  deal: 'handshake', contract: 'file-signature', sign: 'pen', write: 'pen', read: 'book-open', teacher: 'graduation-cap', exam: 'clipboard-check', homework: 'notebook-pen', art: 'palette', paint: 'palette',
  design: 'pen-tool', theatre: 'drama', film: 'clapperboard', movie: 'clapperboard', news: 'newspaper', radio: 'radio', tv: 'tv', podcast: 'podcast', language: 'languages', translate: 'languages',
  speak: 'mic', talk: 'message-circle', child: 'baby', old: 'user', age: 'hourglass', birthday: 'cake', cake: 'cake', party: 'party-popper', travel: 'plane',
  hotel: 'bed', beach: 'sun', compass: 'compass', ticket: 'ticket', luggage: 'luggage', passport: 'id-card', id: 'id-card', identity: 'id-card', privacy: 'eye-off',
  anonymous: 'eye-off', spy: 'eye', hacker: 'skull', attack: 'skull', backup: 'archive', archive: 'archive', version: 'git-commit-horizontal', release: 'tag', tag: 'tag',
  label: 'tag', browser: 'globe', website: 'globe', web: 'globe', internet: 'globe', online: 'globe', dns: 'globe', client: 'laptop', laptop: 'laptop',
  computer: 'laptop', desktop: 'laptop', pc: 'laptop', user: 'user', you: 'user', person: 'user', customer: 'user', visitor: 'user', student: 'graduation-cap', people: 'users',
  team: 'users', users: 'users', group: 'users', crowd: 'users', family: 'users', server: 'server', api: 'server', backend: 'server', host: 'server', endpoint: 'server',
  database: 'database', db: 'database', postgres: 'database', postgresql: 'database', mysql: 'database', sql: 'database', storage: 'database', table: 'database', cache: 'layers', redis: 'layers',
  memory: 'memory-stick', ram: 'memory-stick', disk: 'hard-drive', ssd: 'hard-drive', wifi: 'wifi', 'wi-fi': 'wifi', wireless: 'wifi', router: 'router', network: 'network', signal: 'radio-tower',
  satellite: 'satellite', bank: 'landmark', government: 'landmark', money: 'coins', cost: 'coins', price: 'coins', cash: 'coins', dollar: 'coins', rupee: 'coins', pay: 'wallet',
  wallet: 'wallet', bitcoin: 'bitcoin', crypto: 'bitcoin', lock: 'lock', secure: 'lock', security: 'shield', encrypt: 'lock', encrypted: 'lock', encryption: 'lock', https: 'lock',
  tls: 'lock', ssl: 'lock', password: 'lock', key: 'key', keys: 'key', certificate: 'badge-check', shield: 'shield', firewall: 'shield', cloud: 'cloud', aws: 'cloud',
  azure: 'cloud', phone: 'smartphone', mobile: 'smartphone', smartphone: 'smartphone', app: 'smartphone', email: 'mail', mail: 'mail', inbox: 'mail', message: 'message-circle', chat: 'message-circle',
  sms: 'message-circle', search: 'search', find: 'search', google: 'search', cpu: 'cpu', processor: 'cpu', chip: 'cpu', gpu: 'cpu', time: 'clock', clock: 'clock',
  latency: 'clock', delay: 'clock', wait: 'clock', timer: 'timer', schedule: 'calendar', calendar: 'calendar', date: 'calendar', brain: 'brain', model: 'brain', ai: 'brain',
  llm: 'brain', think: 'brain', mind: 'brain', neuron: 'brain', heart: 'heart', health: 'heart', love: 'heart', blood: 'droplets', doctor: 'stethoscope',
  hospital: 'stethoscope', vaccine: 'syringe', injection: 'syringe', medicine: 'pill', pill: 'pill', virus: 'biohazard', germ: 'biohazard', bacteria: 'biohazard', dna: 'dna', gene: 'dna',
  cell: 'microscope', microscope: 'microscope', atom: 'atom', molecule: 'atom', book: 'book-open', docs: 'book-open', documentation: 'book-open', learn: 'graduation-cap', school: 'graduation-cap', code: 'code',
  program: 'code', function: 'code', bug: 'bug', error: 'triangle-alert', test: 'flask-conical', experiment: 'flask-conical', deploy: 'rocket', launch: 'rocket', rocket: 'rocket', ship: 'rocket',
  sleep: 'bed', bed: 'bed', night: 'moon', moon: 'moon', sun: 'sun', sunlight: 'sun', day: 'sun', light: 'lightbulb', idea: 'lightbulb', insight: 'lightbulb',
  air: 'wind', wind: 'wind', atmosphere: 'wind', sky: 'cloud', earth: 'earth', planet: 'earth', world: 'earth', water: 'droplets', rain: 'droplets', fire: 'flame',
  heat: 'flame', energy: 'zap', power: 'plug', electricity: 'zap', battery: 'battery-charging', snow: 'snowflake', ice: 'snowflake', mountain: 'mountain', ocean: 'waves', sea: 'waves',
  temperature: 'thermometer', weather: 'umbrella', leaf: 'leaf', tree: 'trees', forest: 'trees', food: 'utensils', eat: 'utensils', meal: 'utensils', cook: 'utensils', coffee: 'coffee',
  cafe: 'coffee', 'café': 'coffee', car: 'car', drive: 'car', plane: 'plane', flight: 'plane', train: 'train-front', home: 'house', house: 'house', city: 'building-2',
  office: 'building-2', building: 'building-2', shop: 'shopping-cart', store: 'shopping-cart', cart: 'shopping-cart', buy: 'shopping-cart', delivery: 'truck', truck: 'truck', package: 'package', box: 'package',
  gift: 'gift', chart: 'chart-bar', graph: 'chart-line', data: 'chart-bar', stats: 'chart-bar', metrics: 'chart-line', video: 'video', camera: 'camera', photo: 'image', image: 'image',
  music: 'music', audio: 'music', sound: 'music', voice: 'mic', mic: 'mic', star: 'star', favorite: 'star', check: 'circle-check', done: 'circle-check', success: 'circle-check',
  warning: 'triangle-alert', danger: 'triangle-alert', risk: 'triangle-alert', question: 'circle-help', help: 'circle-help', target: 'target', goal: 'target', map: 'map', location: 'map-pin', place: 'map-pin',
  settings: 'settings', config: 'settings', tool: 'wrench', tools: 'wrench', fix: 'wrench', link: 'link', chain: 'link', blockchain: 'link', hash: 'hash', filter: 'filter',
  git: 'git-branch', branch: 'git-branch', github: 'github', terminal: 'terminal', cli: 'terminal', shell: 'terminal', file: 'file-text', document: 'file-text', pdf: 'file-text', folder: 'folder',
  upload: 'upload', download: 'download', sync: 'refresh-cw', refresh: 'refresh-cw', retry: 'repeat', loop: 'repeat', repeat: 'repeat', speed: 'gauge', fast: 'gauge', performance: 'gauge',
  slow: 'turtle', robot: 'bot', bot: 'bot', agent: 'bot', queue: 'list', list: 'list', stack: 'layers', layers: 'layers', sort: 'list-ordered', random: 'dice-5',
  dice: 'dice-5', math: 'sigma', formula: 'sigma', equation: 'sigma', percent: 'percent', infinity: 'infinity', puzzle: 'puzzle', trophy: 'trophy', win: 'trophy', flag: 'flag',
  bell: 'bell', notification: 'bell', alert: 'bell', eye: 'eye', watch: 'eye', see: 'eye', ear: 'ear', listen: 'ear', hand: 'hand', touch: 'hand',
  like: 'thumbs-up', scale: 'scale', balance: 'scale', law: 'scale', calculator: 'calculator', activity: 'activity', pulse: 'activity', baby: 'baby', cat: 'cat', dog: 'dog',
  bird: 'bird', fish: 'fish', walk: 'footprints', step: 'footprints',
}

/** Icon name for a label: explicit `@name` prefix wins, then the first known keyword. Returns undefined when nothing fits. */
export function iconFor(label: string): string | undefined {
  const m = label.match(/^@([a-z0-9-]+)\s+/i)
  if (m) return m[1].toLowerCase()
  const words = label.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(Boolean)
  for (const w of words) if (MAP[w]) return MAP[w]
  for (const w of words) for (const base of [w.replace(/s$/, ''), w.replace(/es$/, ''), w.replace(/ies$/, 'y')]) if (base !== w && MAP[base]) return MAP[base]
  return undefined
}
/** Strip an explicit `@icon ` prefix from a label. */
export const stripIcon = (label: string) => label.replace(/^@[a-z0-9-]+\s+/i, '')
