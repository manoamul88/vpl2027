import type {
  BattingStyle,
  PlayerRole,
  PlayerStats,
  PlayerTier,
  VplPlayer,
  VplTeam,
} from './types.ts';

export const TEAM_TOTAL_BUDGET = 1000;
export const PLAYER_BASE_POINTS = 20;
export const AUCTION_POOL_TARGET = 115;
export const PLAYERS_PER_TEAM_REGISTRY = 32;

export const VPL_TEAMS: VplTeam[] = [
  { id: 't01', name: 'Vaniyambadi Royals', shortCode: 'VPR', zone: 'Town Hall', ownerName: 'Imran Basha', primaryColor: '#1E3A8A', accentColor: '#F59E0B', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't02', name: 'Ambur Strikers', shortCode: 'AMS', zone: 'Ambur Road', ownerName: 'Karthik Selvam', primaryColor: '#065F46', accentColor: '#34D399', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't03', name: 'Valayampet Chargers', shortCode: 'VLC', zone: 'Valayampet', ownerName: 'Naveen Kumar', primaryColor: '#991B1B', accentColor: '#FBBF24', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't04', name: 'Newtown Titans', shortCode: 'NTT', zone: 'Newtown', ownerName: 'Faisal Ahmed', primaryColor: '#3730A3', accentColor: '#38BDF8', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't05', name: 'Khaderpet Knights', shortCode: 'KPK', zone: 'Khaderpet', ownerName: 'Suhail Khan', primaryColor: '#581C87', accentColor: '#EAB308', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't06', name: 'Periyapet Super Kings', shortCode: 'PSK', zone: 'Periyapet', ownerName: 'Dinesh Raj', primaryColor: '#92400E', accentColor: '#FDE047', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't07', name: 'Jaffrabad Jaguars', shortCode: 'JFJ', zone: 'Jaffrabad', ownerName: 'Tariq Anwar', primaryColor: '#0F766E', accentColor: '#FACC15', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't08', name: 'Alangayam Avengers', shortCode: 'ALA', zone: 'Alangayam', ownerName: 'Prakash Mani', primaryColor: '#1D4ED8', accentColor: '#FB923C', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't09', name: 'Udayendiram Warriors', shortCode: 'UDW', zone: 'Udayendiram', ownerName: 'Aravind Natarajan', primaryColor: '#7C2D12', accentColor: '#FCD34D', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't10', name: 'Chettiyappanur Challengers', shortCode: 'CHC', zone: 'Chettiyappanur', ownerName: 'Vignesh Babu', primaryColor: '#B91C1C', accentColor: '#F8FAFC', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't11', name: 'Govindapuram Giants', shortCode: 'GPG', zone: 'Govindapuram', ownerName: 'Ramesh Prabhu', primaryColor: '#0369A1', accentColor: '#FDE047', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't12', name: 'Muslimpur Monarchs', shortCode: 'MPM', zone: 'Muslimpur', ownerName: 'Zaid Hussain', primaryColor: '#047857', accentColor: '#FBBF24', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't13', name: 'Palar Panthers', shortCode: 'PLP', zone: 'Palar Riverbank', ownerName: 'Sathish Murugan', primaryColor: '#334155', accentColor: '#38BDF8', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't14', name: 'Yelagiri Eagles', shortCode: 'YLE', zone: 'Yelagiri Hills', ownerName: 'Harish Moorthy', primaryColor: '#155E75', accentColor: '#FBBF24', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't15', name: 'Tirupattur Tigers', shortCode: 'TPT', zone: 'Tirupattur', ownerName: 'Madhan Mohan', primaryColor: '#C2410C', accentColor: '#FEF08A', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't16', name: 'Vellore Vipers', shortCode: 'VLV', zone: 'Vellore', ownerName: 'Raghu Ram', primaryColor: '#4338CA', accentColor: '#A3E635', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't17', name: 'Natrampalli Ninjas', shortCode: 'NPN', zone: 'Natrampalli', ownerName: 'Kishore Varma', primaryColor: '#1E293B', accentColor: '#F43F5E', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't18', name: 'Bargur Blasters', shortCode: 'BGB', zone: 'Bargur', ownerName: 'Deepak Krishnan', primaryColor: '#9D174D', accentColor: '#FDE047', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't19', name: 'Jolarpet Jets', shortCode: 'JPJ', zone: 'Jolarpet', ownerName: 'Ashwin Sundar', primaryColor: '#0284C7', accentColor: '#F8FAFC', totalBudget: TEAM_TOTAL_BUDGET },
  { id: 't20', name: 'Pernambut Mavericks', shortCode: 'PNM', zone: 'Pernambut', ownerName: 'Salman Shariff', primaryColor: '#3F6212', accentColor: '#FACC15', totalBudget: TEAM_TOTAL_BUDGET },
];

const FIRST_NAMES = [
  'Aadil', 'Aakash', 'Aarif', 'Abhishek', 'Adithya', 'Ajith', 'Akbar', 'Akhil',
  'Amjad', 'Anand', 'Anwar', 'Arjun', 'Aravind', 'Arif', 'Ashfaq', 'Ashok',
  'Ashwin', 'Aswin', 'Ayyappan', 'Azhar', 'Bala', 'Balaji', 'Bharath', 'Bhuvan',
  'Bilal', 'Chandru', 'Charan', 'Danish', 'Darshan', 'Deepak', 'Dev', 'Dhanush',
  'Dinesh', 'Elango', 'Faizal', 'Farhan', 'Feroz', 'Ganesh', 'Gautham', 'Gokul',
  'Gopal', 'Gopi', 'Govind', 'Hafeez', 'Harish', 'Harsha', 'Hasan', 'Hemanth',
  'Ibrahim', 'Imran', 'Irfan', 'Ishaan', 'Jaffer', 'Jagadeesh', 'Jagan', 'Javed',
  'Jeeva', 'Kabilan', 'Kadir', 'Kalai', 'Kamal', 'Karthik', 'Kathir', 'Kavin',
  'Kiran', 'Kishore', 'Krishna', 'Kumar', 'Lokesh', 'Madhan', 'Mahesh', 'Mani',
  'Manoj', 'Marimuthu', 'Mathew', 'Meeran', 'Mohan', 'Mubarak', 'Mugesh', 'Mukesh',
  'Murali', 'Murugan', 'Muthu', 'Nadeem', 'Nandha', 'Naren', 'Naseer', 'Naveen',
  'Nikhil', 'Nirmal', 'Nithin', 'Omar', 'Palani', 'Pandi', 'Parthiban', 'Prabhu',
  'Pradeep', 'Prakash', 'Pranav', 'Prasad', 'Prasanth', 'Praveen', 'Prem', 'Pugal',
  'Rafiq', 'Raghu', 'Rahim', 'Rahul', 'Raja', 'Rajesh', 'Rakesh', 'Ram',
  'Ramesh', 'Ranjith', 'Rashid', 'Ravi', 'Raza', 'Riyaz', 'Rohan', 'Rohit',
  'Sabari', 'Sadiq', 'Sagar', 'Sahil', 'Sajid', 'Salman', 'Sameer', 'Santhosh',
  'Saravanan', 'Sathish', 'Senthil', 'Shafiq', 'Shahid', 'Shankar', 'Shariff', 'Shiva',
  'Siddharth', 'Siva', 'Sohail', 'Sridhar', 'Sriram', 'Subash', 'Sudhakar', 'Suhail',
  'Suman', 'Sundar', 'Surya', 'Syed', 'Tamil', 'Tanveer', 'Tariq', 'Thamarai',
  'Uday', 'Umar', 'Vamsi', 'Varun', 'Vasanth', 'Velu', 'Venkat', 'Vignesh',
  'Vijay', 'Vikram', 'Vimal', 'Vinay', 'Vinoth', 'Vishal', 'Vivek', 'Wasim',
  'Yasar', 'Yash', 'Yogesh', 'Yusuf', 'Zaid', 'Zakir', 'Zeeshan', 'Zubair',
];

const LAST_NAMES = [
  'Ahmed', 'Ali', 'Anand', 'Anwar', 'Babu', 'Balaji', 'Basha', 'Chandran',
  'Devaraj', 'Durai', 'Ganapathy', 'Ganesan', 'Gopal', 'Hussain', 'Ibrahim', 'Kannan',
  'Karthik', 'Khan', 'Krishnan', 'Kumar', 'Mani', 'Manickam', 'Meeran', 'Mohan',
  'Moorthy', 'Murugan', 'Natarajan', 'Nazar', 'Palanisamy', 'Pandian', 'Perumal', 'Prabhu',
  'Prakash', 'Qureshi', 'Raghavan', 'Rahman', 'Raj', 'Rajan', 'Rajendran', 'Ramachandran',
  'Raman', 'Ramesh', 'Ranganathan', 'Rao', 'Rasheed', 'Sankar', 'Saravanan', 'Selvam',
  'Senthil', 'Shankar', 'Shariff', 'Sheikh', 'Srinivasan', 'Subramanian', 'Sundar', 'Suresh',
  'Swaminathan', 'Thangaraj', 'Thirumalai', 'Varma', 'Velayutham', 'Venkatesh', 'Vijayan', 'Yusuf',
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
  const players: VplPlayer[] = [];
  const usedNames = new Set<string>();

  const rolesCycle: PlayerRole[] = [
    'Batsman', 'Bowler', 'All-Rounder', 'Wicket-Keeper',
    'Batsman', 'Bowler', 'All-Rounder', 'Batsman',
    'Bowler', 'All-Rounder', 'Batsman', 'Bowler',
    'All-Rounder', 'Wicket-Keeper', 'Batsman', 'Bowler',
    'Batsman', 'All-Rounder', 'Bowler', 'Batsman',
    'All-Rounder', 'Bowler', 'Batsman', 'Wicket-Keeper',
    'Bowler', 'All-Rounder', 'Batsman', 'Bowler',
    'Batsman', 'All-Rounder', 'Bowler', 'Emerging' as unknown as PlayerRole,
  ];

  // Exact 115 auction-pool allocation across 20 teams:
  // First 15 teams contribute 6 players each (90), remaining 5 teams contribute 5 players each (25) => 115 players total.
  let globalIdx = 1;

  for (let tIdx = 0; tIdx < VPL_TEAMS.length; tIdx++) {
    const team = VPL_TEAMS[tIdx];
    const auctionSlotsForTeam = tIdx < 15 ? 6 : 5;

    for (let pSlot = 0; pSlot < PLAYERS_PER_TEAM_REGISTRY; pSlot++) {
      const role: PlayerRole =
        pSlot === PLAYERS_PER_TEAM_REGISTRY - 1
          ? 'All-Rounder'
          : rolesCycle[pSlot % rolesCycle.length];

      let fullName = '';
      for (let attempt = 0; attempt < 50; attempt++) {
        const fn = FIRST_NAMES[Math.floor(rand() * FIRST_NAMES.length)];
        const ln = LAST_NAMES[Math.floor(rand() * LAST_NAMES.length)];
        const candidate = `${fn} ${ln}`;
        if (!usedNames.has(candidate)) {
          fullName = candidate;
          usedNames.add(candidate);
          break;
        }
      }
      if (!fullName) {
        fullName = `VPL Player ${globalIdx}`;
      }

      const tier: PlayerTier =
        pSlot < 2
          ? 'Marquee'
          : pSlot < 7
            ? 'Tier A'
            : pSlot < 19
              ? 'Tier B'
              : 'Emerging';

      const battingStyle: BattingStyle = rand() > 0.28 ? 'Right-Hand Bat' : 'Left-Hand Bat';
      const styleOptions = BOWLING_STYLES[role];
      const bowlingStyle = styleOptions[Math.floor(rand() * styleOptions.length)];
      const age = tier === 'Emerging' ? 18 + Math.floor(rand() * 5) : 21 + Math.floor(rand() * 13);
      const stats = buildPlayerStats(role, tier, rand);

      players.push({
        id: `p${String(globalIdx).padStart(3, '0')}`,
        name: fullName,
        homeTeamId: team.id,
        role,
        battingStyle,
        bowlingStyle,
        age,
        tier,
        basePoints: PLAYER_BASE_POINTS,
        defaultInAuctionPool: pSlot < auctionSlotsForTeam,
        stats,
      });

      globalIdx++;
    }
  }

  return players;
}

export const VPL_PLAYERS: VplPlayer[] = generateLeaguePlayers();

export const VPL_TEAM_MAP: Record<string, VplTeam> = Object.fromEntries(
  VPL_TEAMS.map((t) => [t.id, t])
);

export const VPL_PLAYER_MAP: Record<string, VplPlayer> = Object.fromEntries(
  VPL_PLAYERS.map((p) => [p.id, p])
);

export function getDefaultAuctionPoolIds(): string[] {
  const shortlisted = VPL_PLAYERS.filter((p) => p.defaultInAuctionPool);
  // Sort by tier priority (Marquee -> Tier A -> Tier B) so the live auction opens with marquee stars
  const tierWeight: Record<PlayerTier, number> = {
    Marquee: 0,
    'Tier A': 1,
    'Tier B': 2,
    Emerging: 3,
  };
  return shortlisted
    .slice()
    .sort((a, b) => {
      const tw = tierWeight[a.tier] - tierWeight[b.tier];
      if (tw !== 0) return tw;
      return b.stats.scoutingIndex - a.stats.scoutingIndex;
    })
    .slice(0, AUCTION_POOL_TARGET)
    .map((p) => p.id);
}
