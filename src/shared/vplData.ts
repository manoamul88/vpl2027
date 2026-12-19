import type {
  BattingStyle,
  PlayerRole,
  PlayerStats,
  PlayerTier,
  VplPlayer,
  VplTeam,
} from './types.ts';

export const TEAM_TOTAL_BUDGET = 1000;
export const PLAYER_BASE_POINTS = 30;
export const BID_INCREMENT_POINTS = 10;

export const VPL_TEAMS: VplTeam[] = [
  { id: "t01", name: "GENERAL", shortCode: "GEN", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#334155", accentColor: "#F59E0B", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t02", name: "VANIYAMBADI 11 STAR", shortCode: "V11", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#1E3A8A", accentColor: "#FBBF24", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t03", name: "VANIYAMBADI AVENGERS", shortCode: "VAV", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#991B1B", accentColor: "#FDE047", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t04", name: "VANIYAMBADI BLACK PANTHERS", shortCode: "VBP", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#111827", accentColor: "#EAB308", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t05", name: "VANIYAMBADI CHASERS LIONS", shortCode: "VCL", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#92400E", accentColor: "#38BDF8", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t06", name: "VANIYAMBADI ELITE", shortCode: "VEL", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#3730A3", accentColor: "#34D399", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t07", name: "VANIYAMBADI FANTASTIC 11'S", shortCode: "VF1", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#0F766E", accentColor: "#FACC15", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t08", name: "VANIYAMBADI FIGHTERS", shortCode: "VFG", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#B91C1C", accentColor: "#F8FAFC", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t09", name: "VANIYAMBADI GEM STONES", shortCode: "VGS", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#0369A1", accentColor: "#FDE047", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t10", name: "VANIYAMBADI HITTERS", shortCode: "VHT", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#7C2D12", accentColor: "#FB923C", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t11", name: "VANIYAMBADI ILAMPUYAL", shortCode: "VIL", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#581C87", accentColor: "#FACC15", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t12", name: "VANIYAMBADI LEGENDS", shortCode: "VLG", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#065F46", accentColor: "#FDE047", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t13", name: "VANIYAMBADI LITTLE FRIENDS", shortCode: "VLF", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#1D4ED8", accentColor: "#34D399", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t14", name: "VANIYAMBADI RISING ROYAL VIKINGS", shortCode: "VRV", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#4338CA", accentColor: "#F59E0B", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t15", name: "VANIYAMBADI SHADOW SPARKS", shortCode: "VSS", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#1E293B", accentColor: "#F43F5E", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t16", name: "VANIYAMBADI SMASHERS", shortCode: "VSM", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#C2410C", accentColor: "#FEF08A", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t17", name: "VANIYAMBADI SUPER STRIKERS", shortCode: "VST", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#9D174D", accentColor: "#FDE047", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t18", name: "VANIYAMBADI SUPERKINGS", shortCode: "VSK", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#A16207", accentColor: "#FEF08A", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t19", name: "VANIYAMBADI TITANS", shortCode: "VTT", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#0284C7", accentColor: "#F8FAFC", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t20", name: "VANIYAMBADI UNITED STRIKERS", shortCode: "VUS", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#047857", accentColor: "#FBBF24", totalBudget: TEAM_TOTAL_BUDGET },
  { id: "t21", name: "VANIYAMBADI WARRIORS", shortCode: "VWR", zone: "Vaniyambadi", ownerName: "Franchise Desk", primaryColor: "#3F6212", accentColor: "#FACC15", totalBudget: TEAM_TOTAL_BUDGET },
];

type RawSquadEntry = readonly [
  serialNumber: string,
  name: string,
  homeTeamId: string,
  role: PlayerRole,
];

const VPL_RAW_SQUAD: readonly RawSquadEntry[] = [
  ["1", "THIRUMALAI G", "t01", "All-Rounder"],
  ["2", "SURYA R", "t01", "All-Rounder"],
  ["3", "RAGAVAN", "t01", "All-Rounder"],
  ["4", "KAMAL M", "t01", "All-Rounder"],
  ["5", "NETHAJI P", "t01", "All-Rounder"],
  ["6", "SARAVANAN", "t02", "Batsman"],
  ["7", "SANTHOSH KUMAR", "t02", "Batsman"],
  ["8", "VASUDEVAN DURAIRAJ", "t02", "All-Rounder"],
  ["9", "KISHORE S", "t02", "All-Rounder"],
  ["10", "SRINIVASAN", "t02", "Batsman"],
  ["11", "PRASANTH V", "t02", "Batsman"],
  ["12", "RAJKUMAR MANI", "t02", "All-Rounder"],
  ["13", "NAVEEN KUMAR G", "t02", "Batsman"],
  ["14", "SALMAN", "t02", "All-Rounder"],
  ["15", "SILAMBARASAN S", "t02", "Batsman"],
  ["16", "MOHAN KUMAR", "t02", "All-Rounder"],
  ["17", "SUDHAKAR S", "t02", "Wicket-Keeper"],
  ["18", "V SURESH", "t02", "Batsman"],
  ["19", "VIJAYKUMAR S", "t02", "All-Rounder"],
  ["20", "RAJKUMAR C", "t02", "Bowler"],
  ["21", "VELU K", "t02", "All-Rounder"],
  ["22", "RAMESH D", "t02", "Batsman"],
  ["23", "PRABHAKAR K", "t02", "All-Rounder"],
  ["24", "GOKULNATH G", "t02", "All-Rounder"],
  ["25", "SUBASH M", "t03", "All-Rounder"],
  ["26", "MATHAN KUMAR SHANMUGAN", "t03", "Batsman"],
  ["27", "ARAVINDH A", "t03", "Bowler"],
  ["28", "RAGUL R", "t03", "Bowler"],
  ["29", "MANI MARAN V", "t03", "Batsman"],
  ["30", "LOGESHWARAN M", "t03", "All-Rounder"],
  ["31", "RAGULSHANKAR", "t03", "All-Rounder"],
  ["32", "NITHISH P", "t03", "All-Rounder"],
  ["33", "AMARAN PAPIRAJ", "t03", "Batsman"],
  ["34", "RANJITH KUMAR", "t03", "Bowler"],
  ["35", "MANO MANI", "t03", "Batsman"],
  ["36", "JAWAHAR SRINATH", "t03", "Batsman"],
  ["37", "VINOTHKUMAR", "t03", "Batsman"],
  ["38", "SETHU M", "t03", "Batsman"],
  ["39", "ABU BAKER", "t04", "All-Rounder"],
  ["40", "MUNIRAJ", "t04", "Wicket-Keeper"],
  ["41", "PRABAKARAN K", "t04", "All-Rounder"],
  ["42", "ANOJIKUMAR", "t04", "All-Rounder"],
  ["43", "KANNADHASAN", "t04", "All-Rounder"],
  ["44", "ARUN KUMAR", "t04", "All-Rounder"],
  ["45", "TAMILRAJAN K", "t04", "All-Rounder"],
  ["46", "MOHAMMED YASEEN", "t04", "All-Rounder"],
  ["47", "ELANCHEZHIYAN", "t04", "Batsman"],
  ["48", "RANJITHKUMAR", "t04", "Wicket-Keeper"],
  ["49", "ABUL HASSAN", "t04", "All-Rounder"],
  ["50", "ARUN S", "t04", "All-Rounder"],
  ["51", "KAVIYARASAN", "t04", "All-Rounder"],
  ["52", "ASWIN", "t04", "All-Rounder"],
  ["53", "GOWTHAM K", "t04", "Wicket-Keeper"],
  ["54", "UDAYA PANDIYAN", "t04", "All-Rounder"],
  ["55", "SYED SIDDIQUE", "t04", "All-Rounder"],
  ["56", "POOVENDHIRAN", "t04", "Wicket-Keeper"],
  ["57", "RAJASAMU", "t04", "All-Rounder"],
  ["58", "PRAVIN RAJ G", "t05", "Wicket-Keeper"],
  ["59", "VIGNESH A", "t05", "Batsman"],
  ["60", "VIGNESH V", "t05", "Batsman"],
  ["61", "ANBUSELVAN V", "t05", "Bowler"],
  ["62", "A GUNA", "t05", "Batsman"],
  ["63", "SATHISH KUMAR RS", "t05", "Batsman"],
  ["64", "VIGNESHWAREN D", "t05", "Batsman"],
  ["65", "MURALIDHARAN K", "t05", "All-Rounder"],
  ["66", "SANJAY D", "t05", "All-Rounder"],
  ["67", "RAJESH R", "t05", "Batsman"],
  ["68", "JAGADEESHWARAN G", "t06", "Batsman"],
  ["69", "BARATH RAVI", "t06", "Bowler"],
  ["70", "JANUSAN SARGUNARAJ", "t06", "All-Rounder"],
  ["71", "PRADEEP S", "t06", "All-Rounder"],
  ["72", "RAMCHANDIRAN G", "t06", "Batsman"],
  ["73", "SAMINATHAN CHINNASAMY", "t06", "Bowler"],
  ["74", "UMACHANDAR VENKATESAN", "t06", "All-Rounder"],
  ["75", "RAGUL M", "t06", "Bowler"],
  ["76", "SUGAN S", "t06", "Batsman"],
  ["77", "CHANDRAVANAN", "t06", "Batsman"],
  ["78", "RAKESH K", "t06", "Batsman"],
  ["79", "KARTHIK", "t07", "Bowler"],
  ["80", "ABI", "t07", "All-Rounder"],
  ["81", "GOWTHAM P", "t07", "Batsman"],
  ["82", "HARINATH", "t07", "Batsman"],
  ["83", "SANTHPRAKASH A", "t07", "All-Rounder"],
  ["84", "PRAVEEN RAJ", "t07", "Bowler"],
  ["85", "VIKRAM", "t07", "Bowler"],
  ["86", "UDHAYA KUMAR", "t07", "All-Rounder"],
  ["87", "NIRESH KUMAR", "t07", "Wicket-Keeper"],
  ["88", "NIRMAL KUMAR", "t07", "Batsman"],
  ["89", "SANDEEP KUMAR", "t07", "Bowler"],
  ["90", "MUTHAMIZHAH", "t07", "All-Rounder"],
  ["91", "AJITH KUMAR K", "t08", "Batsman"],
  ["92", "ALLIMUTHU A", "t08", "Bowler"],
  ["93", "SIVAKUMAR D", "t08", "Wicket-Keeper"],
  ["94", "MANOJ A", "t08", "Batsman"],
  ["95", "YOKESH S", "t08", "Bowler"],
  ["96", "BHARATH KUMAR", "t08", "All-Rounder"],
  ["97", "S PRABAGARAN", "t08", "All-Rounder"],
  ["98", "SHAHUL HAMEED N", "t08", "Batsman"],
  ["99", "RAJKUMAR R", "t08", "Batsman"],
  ["100", "SHAHUL HAMEED M", "t08", "Bowler"],
  ["101", "KARTHIK VJ", "t05", "Bowler"],
  ["102", "GOKULNATH", "t09", "Batsman"],
  ["103", "KADHIRAVAN R", "t09", "Batsman"],
  ["104", "SELVARAJ", "t09", "Batsman"],
  ["105", "VISHNU D", "t09", "Batsman"],
  ["106", "HARISH R", "t09", "Wicket-Keeper"],
  ["107", "GOKUL KRISHNAN S", "t09", "Batsman"],
  ["108", "MOHMMED TABREZ A", "t09", "Batsman"],
  ["109", "DEVESHWAR", "t09", "Bowler"],
  ["110", "NITHIN PRABHU", "t09", "All-Rounder"],
  ["111", "JAGAN V", "t09", "Bowler"],
  ["112", "LOKESHRAJ G", "t09", "Batsman"],
  ["113", "RANJIT KUMAR", "t10", "All-Rounder"],
  ["114", "SARAVANAN KUTTI", "t10", "All-Rounder"],
  ["115", "VINOTHKUMAR R", "t10", "All-Rounder"],
  ["116", "RUBAN S", "t10", "All-Rounder"],
  ["117", "SUDHAKAR", "t10", "All-Rounder"],
  ["118", "SILAMBARASAN S", "t10", "All-Rounder"],
  ["119", "SANTHOSH G", "t10", "All-Rounder"],
  ["120", "DIVAKAR R", "t10", "All-Rounder"],
  ["121", "SELVA KUMAR K", "t11", "All-Rounder"],
  ["122", "ARUL C", "t11", "All-Rounder"],
  ["123", "MUTHU J", "t11", "Batsman"],
  ["124", "RAMKUMAR DS", "t11", "All-Rounder"],
  ["125", "ANUMUTHU A", "t11", "Batsman"],
  ["126", "PARAMESH V", "t11", "Batsman"],
  ["127", "KAMALESH E", "t11", "All-Rounder"],
  ["128", "PRABHU G", "t11", "All-Rounder"],
  ["129", "DHILEEPAN", "t11", "All-Rounder"],
  ["130", "MANIKANDAN S", "t11", "Batsman"],
  ["131", "CHATRAPATHI M", "t11", "All-Rounder"],
  ["132", "G PRAKASH", "t11", "All-Rounder"],
  ["133", "TAMILARASAN V", "t11", "All-Rounder"],
  ["134", "KARTHICK R", "t11", "All-Rounder"],
  ["135", "KUMAAN G", "t11", "Batsman"],
  ["136", "MADHAN KUMAR M", "t12", "All-Rounder"],
  ["137", "RAMKI", "t12", "Batsman"],
  ["138", "KARTHIKEYAN G", "t12", "Wicket-Keeper"],
  ["139", "BHARATH J", "t12", "Batsman"],
  ["140", "RAGUL", "t12", "Batsman"],
  ["141", "GUNASEKARAN T", "t12", "All-Rounder"],
  ["142", "MUNISAMY PARTHIBAN", "t12", "Batsman"],
  ["143", "PREMKUMAR", "t12", "All-Rounder"],
  ["144", "INDIRAKUMAR", "t12", "All-Rounder"],
  ["145", "SELVAGANAPTHY", "t12", "Bowler"],
  ["146", "NANDHAKUMAR", "t12", "All-Rounder"],
  ["147", "PRADHAP", "t12", "All-Rounder"],
  ["148", "SURYA J", "t12", "All-Rounder"],
  ["149", "MANOJ P", "t12", "All-Rounder"],
  ["150", "SENTHIL", "t12", "All-Rounder"],
  ["151", "PARASURAMAN", "t12", "Batsman"],
  ["152", "R SANTHOSH", "t13", "Bowler"],
  ["153", "THIRUMAL M", "t13", "All-Rounder"],
  ["154", "TAMILARASAN V", "t13", "All-Rounder"],
  ["155", "JAGATHEESH", "t13", "Bowler"],
  ["156", "GOPI M", "t13", "Bowler"],
  ["157", "V DEEPAK", "t13", "Bowler"],
  ["158", "SUGUMAR S", "t13", "All-Rounder"],
  ["159", "RAMAN V", "t13", "All-Rounder"],
  ["160", "RAJESH KANNA", "t13", "Wicket-Keeper"],
  ["161", "V KARTHIKEYAN", "t13", "Batsman"],
  ["162", "GOKUL K", "t14", "Batsman"],
  ["163", "H AZEEM BASHA", "t14", "All-Rounder"],
  ["164", "NAMBI RAJ", "t14", "All-Rounder"],
  ["165", "SAQUIB UR RAHMAN", "t14", "All-Rounder"],
  ["166", "ELUMALAI VENKATESAN", "t14", "All-Rounder"],
  ["167", "DHANUSH M", "t14", "Wicket-Keeper"],
  ["168", "S CHINNA", "t14", "Batsman"],
  ["169", "SURENDHAR JAYAPAL", "t14", "Batsman"],
  ["170", "THARUN SURESH", "t14", "All-Rounder"],
  ["171", "VIJAY PRATHAP", "t14", "All-Rounder"],
  ["172", "ENOCH REHOBOTH", "t15", "All-Rounder"],
  ["173", "GLADSON", "t15", "Wicket-Keeper"],
  ["174", "JAGADEESH", "t15", "Batsman"],
  ["175", "SANTHOSH KUMAR", "t15", "Wicket-Keeper"],
  ["176", "VIJAYKAMAL", "t15", "All-Rounder"],
  ["177", "PARTHASARATHI", "t15", "All-Rounder"],
  ["178", "ROHIT", "t15", "Batsman"],
  ["179", "VENAGAIYAN", "t15", "Batsman"],
  ["180", "SABARI VASAN", "t15", "All-Rounder"],
  ["181", "JEEVA U", "t15", "All-Rounder"],
  ["182", "VIJAYAKUMAR A", "t15", "Bowler"],
  ["183", "SANTHOSH DHAYALAN", "t16", "All-Rounder"],
  ["184", "SUGANTHIRAN S", "t16", "All-Rounder"],
  ["185", "NAVEEN RAJ T", "t16", "Batsman"],
  ["186", "POOVARASAN K", "t16", "All-Rounder"],
  ["187", "PRASANTH S", "t16", "Bowler"],
  ["188", "ARAVINDAN KUMAR", "t16", "Batsman"],
  ["189", "VASANTH S", "t16", "All-Rounder"],
  ["190", "SACHIN S", "t16", "Batsman"],
  ["191", "VIGNESH RAJINI", "t16", "Batsman"],
  ["192", "SUGIKUMAR R", "t16", "All-Rounder"],
  ["193", "GOPI S", "t17", "Batsman"],
  ["194", "SOUNDARAJAN", "t17", "Batsman"],
  ["195", "MADHESHWARAN", "t17", "Bowler"],
  ["196", "PARTHIBAN SIVA KUMAR", "t17", "All-Rounder"],
  ["197", "THOLKAPPIAN", "t17", "All-Rounder"],
  ["198", "THANGAVEL", "t17", "All-Rounder"],
  ["199", "UTTAM SHA", "t17", "All-Rounder"],
  ["200", "JAYABHARATH", "t17", "All-Rounder"],
  ["201", "SATHISH KUMAR", "t17", "All-Rounder"],
  ["202", "MOULISHWAR", "t17", "All-Rounder"],
  ["203", "PRADEEP RAVICHADRAN", "t17", "Batsman"],
  ["204", "SURIYA", "t17", "All-Rounder"],
  ["205", "SHANAWAZ SM", "t18", "All-Rounder"],
  ["206", "MA TABRAZ AHMED", "t18", "All-Rounder"],
  ["207", "MOHAMMED AAKIF J", "t18", "All-Rounder"],
  ["208", "SULTHAN S", "t18", "Batsman"],
  ["209", "MOHAMMED NAYEEM P", "t18", "Batsman"],
  ["210", "NAYEEM AHMED", "t18", "All-Rounder"],
  ["211", "SALMAN KHAN", "t18", "Wicket-Keeper"],
  ["212", "MOHAMMED ANZAR", "t18", "Bowler"],
  ["213", "A MOHAMMED MALHAAN", "t18", "Bowler"],
  ["214", "SHAKEEL AHMED", "t18", "Batsman"],
  ["215", "MOHAMMED SALEEM KAMRAN ML", "t18", "Bowler"],
  ["216", "DHARANI SOUNDAR", "t19", "Batsman"],
  ["217", "R DASS", "t19", "All-Rounder"],
  ["218", "R TAMILZHARASAN", "t19", "Wicket-Keeper"],
  ["219", "AJITH KUMAR", "t19", "Wicket-Keeper"],
  ["220", "DIVAGAR S", "t19", "Batsman"],
  ["221", "SENTHIL THALAPATHI KITTU", "t19", "All-Rounder"],
  ["222", "KANNADASAN", "t19", "All-Rounder"],
  ["223", "MOHAMMED UVAIZ", "t19", "All-Rounder"],
  ["224", "SARANGABANI", "t19", "All-Rounder"],
  ["225", "POOVARASAN", "t19", "All-Rounder"],
  ["226", "MAGESH VARMA", "t19", "Bowler"],
  ["227", "JAGADEESH", "t19", "All-Rounder"],
  ["228", "JAFFER", "t20", "Bowler"],
  ["229", "SAMEEULLAH K", "t20", "Batsman"],
  ["230", "MOHAMMED NADEEM H", "t20", "All-Rounder"],
  ["231", "SAIFULLAH J", "t20", "All-Rounder"],
  ["232", "MOHAMMED SHAHID", "t20", "All-Rounder"],
  ["233", "MUBARAK A", "t20", "Batsman"],
  ["234", "KHAIFUDDIN K", "t20", "All-Rounder"],
  ["235", "SABEEL AHMED HM", "t20", "All-Rounder"],
  ["236", "IKRAMULLAH N", "t20", "All-Rounder"],
  ["237", "WASEEM AKRAM", "t20", "All-Rounder"],
  ["238", "VISHNU S", "t21", "All-Rounder"],
  ["239", "YUKESH", "t21", "Bowler"],
  ["240", "AJITH KUMAR PR", "t21", "Batsman"],
  ["241", "DINESH RAJENDIRAN", "t21", "All-Rounder"],
  ["242", "VIGNESH D", "t21", "Wicket-Keeper"],
  ["243", "SANTHOSH V", "t21", "All-Rounder"],
  ["244", "VIGNESH S", "t21", "Wicket-Keeper"],
  ["245", "THILAK RAJ", "t21", "All-Rounder"],
  ["246", "KISHORE", "t21", "Bowler"],
  ["247", "DHANUSH RAJ", "t21", "Batsman"],
  ["248", "KALIYAPPAN KUMAR", "t21", "All-Rounder"],
  ["249", "LOKESH", "t21", "Batsman"],
  ["250", "MUTHU PANEER", "t21", "All-Rounder"],
  ["251", "MANIKANDAN", "t21", "Wicket-Keeper"],
  ["252", "ARMAAN MS", "t21", "All-Rounder"],
  ["253", "ABRAR HUSSAIN", "t11", "Bowler"],
  ["254", "MANIMARAN", "t11", "All-Rounder"],
  ["255", "INZIMAMUL HAQ M", "t12", "All-Rounder"],
  ["256", "GOVINDASAMY S", "t12", "All-Rounder"],
  ["257", "VIJI", "t03", "All-Rounder"],
];

const BOWLING_STYLES: Record<PlayerRole, string[]> = {
  Batsman: ['Right-Arm Medium', 'Right-Arm Off-Spin', 'Part-Time Spin'],
  Bowler: ['Right-Arm Fast', 'Left-Arm Fast', 'Right-Arm Leg-Spin', 'Left-Arm Orthodox', 'Right-Arm Off-Spin'],
  'All-Rounder': ['Right-Arm Fast-Medium', 'Left-Arm Medium', 'Right-Arm Off-Spin', 'Left-Arm Orthodox', 'Right-Arm Leg-Spin'],
  'Wicket-Keeper': ['Wicket-Keeper'],
};

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function buildPlayerStats(role: PlayerRole, tier: PlayerTier, rand: () => number): PlayerStats {
  const tierFactor = tier === 'Marquee' ? 1.25 : tier === 'Tier A' ? 1.1 : tier === 'Tier B' ? 0.95 : 0.8;
  const matches = Math.floor((14 + rand() * 58) * (tier === 'Emerging' ? 0.65 : 1));

  let runs = 0;
  let battingAvg = 0;
  let strikeRate = 0;
  let fifties = 0;
  let hundreds = 0;
  let highScoreNum = 0;
  let highScoreNotOut = false;

  let wickets = 0;
  let economy = 0;
  let bowlingAvg = 0;
  let bestBowling = '—';

  if (role === 'Batsman' || role === 'Wicket-Keeper') {
    battingAvg = Number((22 + rand() * 22 * tierFactor).toFixed(1));
    strikeRate = Number((122 + rand() * 38 * (tier === 'Marquee' ? 1.1 : 1)).toFixed(1));
    runs = Math.max(120, Math.round(matches * battingAvg * (0.72 + rand() * 0.28)));
    fifties = Math.max(0, Math.floor(runs / 290));
    hundreds = tier === 'Marquee' && rand() > 0.55 ? 1 : 0;
    highScoreNum = Math.min(118, Math.max(38, Math.round(42 + rand() * 58 * tierFactor)));
    highScoreNotOut = rand() > 0.65;
    wickets = Math.floor(rand() * 3);
    economy = wickets > 0 ? Number((7.5 + rand() * 2.1).toFixed(2)) : 0;
    bowlingAvg = wickets > 0 ? Number((26 + rand() * 14).toFixed(1)) : 0;
    bestBowling = wickets > 0 ? `1/${12 + Math.floor(rand() * 15)}` : '—';
  } else if (role === 'All-Rounder') {
    battingAvg = Number((19 + rand() * 18 * tierFactor).toFixed(1));
    strikeRate = Number((124 + rand() * 36).toFixed(1));
    runs = Math.max(110, Math.round(matches * battingAvg * 0.72));
    fifties = Math.max(0, Math.floor(runs / 340));
    hundreds = 0;
    highScoreNum = Math.max(32, Math.round(35 + rand() * 48 * tierFactor));
    highScoreNotOut = rand() > 0.6;
    wickets = Math.max(6, Math.round(matches * (0.75 + rand() * 0.55 * tierFactor)));
    economy = Number((6.6 + rand() * 1.9).toFixed(2));
    bowlingAvg = Number((19 + rand() * 11).toFixed(1));
    const bestW = Math.min(5, Math.max(2, Math.floor(2 + rand() * 3)));
    bestBowling = `${bestW}/${11 + Math.floor(rand() * 18)}`;
  } else {
    battingAvg = Number((8 + rand() * 9).toFixed(1));
    strikeRate = Number((95 + rand() * 32).toFixed(1));
    runs = Math.max(18, Math.round(matches * battingAvg * 0.35));
    fifties = 0;
    hundreds = 0;
    highScoreNum = Math.max(11, Math.round(12 + rand() * 24));
    highScoreNotOut = rand() > 0.45;
    wickets = Math.max(10, Math.round(matches * (1.05 + rand() * 0.55 * tierFactor)));
    economy = Number((6.1 + rand() * 1.95).toFixed(2));
    bowlingAvg = Number((16.5 + rand() * 10.5).toFixed(1));
    const bestW = Math.min(5, Math.max(3, Math.floor(3 + rand() * 2.5)));
    bestBowling = `${bestW}/${10 + Math.floor(rand() * 16)}`;
  }

  const catches = Math.max(2, Math.round(matches * (role === 'Wicket-Keeper' ? 0.92 : 0.42)));
  const rawIndex =
    tier === 'Marquee'
      ? 88 + rand() * 8
      : tier === 'Tier A'
        ? 80 + rand() * 8
        : tier === 'Tier B'
          ? 71 + rand() * 9
          : 63 + rand() * 8;

  return {
    matches,
    runs,
    battingAvg,
    strikeRate,
    fifties,
    hundreds,
    highScore: `${highScoreNum}${highScoreNotOut ? '*' : ''}`,
    wickets,
    economy,
    bowlingAvg,
    bestBowling,
    catches,
    scoutingIndex: Math.round(rawIndex),
  };
}

function generateLeaguePlayers(): VplPlayer[] {
  const rand = seededRandom(20260401);
  const teamCounter = new Map<string, number>();

  return VPL_RAW_SQUAD.map(([serialNumber, name, homeTeamId, role], idx) => {
    const slotInTeam = teamCounter.get(homeTeamId) ?? 0;
    teamCounter.set(homeTeamId, slotInTeam + 1);

    const tier: PlayerTier =
      slotInTeam < 2
        ? 'Marquee'
        : slotInTeam < 6
          ? 'Tier A'
          : slotInTeam < 12
            ? 'Tier B'
            : 'Emerging';

    const battingStyle: BattingStyle = rand() > 0.28 ? 'Right-Hand Bat' : 'Left-Hand Bat';
    const styleOptions = BOWLING_STYLES[role];
    const bowlingStyle = styleOptions[Math.floor(rand() * styleOptions.length)];
    const age = tier === 'Emerging' ? 18 + Math.floor(rand() * 5) : 21 + Math.floor(rand() * 13);
    const stats = buildPlayerStats(role, tier, rand);

    return {
      id: `p${String(idx + 1).padStart(3, '0')}`,
      serialNumber,
      name,
      homeTeamId,
      role,
      battingStyle,
      bowlingStyle,
      age,
      tier,
      basePoints: PLAYER_BASE_POINTS,
      defaultInAuctionPool: true,
      stats,
    };
  });
}

export const VPL_PLAYERS: VplPlayer[] = generateLeaguePlayers();
export const AUCTION_POOL_TARGET = VPL_PLAYERS.length;

export const VPL_TEAM_MAP: Record<string, VplTeam> = Object.fromEntries(
  VPL_TEAMS.map((t) => [t.id, t])
);

export const VPL_PLAYER_MAP: Record<string, VplPlayer> = Object.fromEntries(
  VPL_PLAYERS.map((p) => [p.id, p])
);

export function getDefaultAuctionPoolIds(): string[] {
  return VPL_PLAYERS.map((p) => p.id);
}
