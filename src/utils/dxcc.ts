/**
 * Lightweight ARRL DXCC prefix table & callsign-to-DXCC resolver.
 * Uses official ARRL DXCC entity numbers so it matches <DXCC> tags in WSJT-X / LoTW / QRZ ADIF logs.
 */
export interface DxccEntity {
  code: string;
  name: string;
}

// Tuple: [prefix, arllDxccCode, shortName]
// Longest-prefix match is used; more specific prefixes override shorter ones.
const DXCC_PREFIX_TABLE: Array<[string, string, string]> = [
  // Asia / East Asia / Oceania
  ['BA', '318', 'China'], ['BD', '318', 'China'], ['BG', '318', 'China'],
  ['BH', '318', 'China'], ['BI', '318', 'China'], ['BJ', '318', 'China'],
  ['BL', '318', 'China'], ['BR', '318', 'China'], ['BT', '318', 'China'],
  ['BY', '318', 'China'], ['BZ', '318', 'China'], ['B', '318', 'China'],
  ['VR', '321', 'Hong Kong'],
  ['XX9', '152', 'Macao'],
  ['BV9P', '505', 'Pratas I.'],
  ['BV', '386', 'Taiwan'], ['BM', '386', 'Taiwan'], ['BN', '386', 'Taiwan'],
  ['BO', '386', 'Taiwan'], ['BP', '386', 'Taiwan'], ['BQ', '386', 'Taiwan'],
  ['BU', '386', 'Taiwan'], ['BW', '386', 'Taiwan'], ['BX', '386', 'Taiwan'],
  ['JA', '339', 'Japan'], ['JB', '339', 'Japan'], ['JC', '339', 'Japan'],
  ['JD1', '192', 'Ogasawara'],
  ['JE', '339', 'Japan'], ['JF', '339', 'Japan'], ['JG', '339', 'Japan'],
  ['JH', '339', 'Japan'], ['JI', '339', 'Japan'], ['JJ', '339', 'Japan'],
  ['JK', '339', 'Japan'], ['JL', '339', 'Japan'], ['JM', '339', 'Japan'],
  ['JN', '339', 'Japan'], ['JO', '339', 'Japan'], ['JP', '339', 'Japan'],
  ['JQ', '339', 'Japan'], ['JR', '339', 'Japan'], ['JS', '339', 'Japan'],
  ['7J', '339', 'Japan'], ['7K', '339', 'Japan'], ['7L', '339', 'Japan'],
  ['7M', '339', 'Japan'], ['7N', '339', 'Japan'], ['8J', '339', 'Japan'],
  ['8N', '339', 'Japan'],
  ['HL', '137', 'S. Korea'], ['DS', '137', 'S. Korea'], ['DT', '137', 'S. Korea'],
  ['6K', '137', 'S. Korea'], ['6L', '137', 'S. Korea'], ['6M', '137', 'S. Korea'],
  ['6N', '137', 'S. Korea'], ['D7', '137', 'S. Korea'], ['D8', '137', 'S. Korea'],
  ['D9', '137', 'S. Korea'],
  ['P5', '344', 'N. Korea'],
  ['JT', '363', 'Mongolia'], ['JU', '363', 'Mongolia'], ['JV', '363', 'Mongolia'],
  ['HS', '387', 'Thailand'], ['E2', '387', 'Thailand'],
  ['XV', '293', 'Vietnam'], ['3W', '293', 'Vietnam'],
  ['XU', '312', 'Cambodia'],
  ['XW', '143', 'Laos'],
  ['XZ', '309', 'Myanmar'],
  ['9M2', '299', 'W. Malaysia'], ['9M4', '299', 'W. Malaysia'],
  ['9M6', '46', 'E. Malaysia'], ['9M8', '46', 'E. Malaysia'],
  ['9W2', '299', 'W. Malaysia'], ['9W6', '46', 'E. Malaysia'], ['9W8', '46', 'E. Malaysia'],
  ['9V', '381', 'Singapore'],
  ['V8', '345', 'Brunei'],
  ['YB', '327', 'Indonesia'], ['YC', '327', 'Indonesia'], ['YD', '327', 'Indonesia'],
  ['YE', '327', 'Indonesia'], ['YF', '327', 'Indonesia'], ['YG', '327', 'Indonesia'],
  ['YH', '327', 'Indonesia'], ['7A', '327', 'Indonesia'], ['7B', '327', 'Indonesia'],
  ['7C', '327', 'Indonesia'], ['7D', '327', 'Indonesia'], ['7E', '327', 'Indonesia'],
  ['7F', '327', 'Indonesia'], ['7G', '327', 'Indonesia'], ['7H', '327', 'Indonesia'],
  ['7I', '327', 'Indonesia'], ['8A', '327', 'Indonesia'],
  ['4W', '511', 'Timor-Leste'],
  ['DU', '375', 'Philippines'], ['DV', '375', 'Philippines'], ['DW', '375', 'Philippines'],
  ['DX', '375', 'Philippines'], ['DY', '375', 'Philippines'], ['DZ', '375', 'Philippines'],
  ['4D', '375', 'Philippines'], ['4E', '375', 'Philippines'], ['4F', '375', 'Philippines'],
  ['4G', '375', 'Philippines'], ['4H', '375', 'Philippines'], ['4I', '375', 'Philippines'],
  ['VU4', '11', 'Andaman/Nicobar'], ['VU7', '142', 'Lakshadweep'], ['VU', '324', 'India'],
  ['AT', '324', 'India'], ['AU', '324', 'India'], ['8T', '324', 'India'],
  ['4S', '315', 'Sri Lanka'],
  ['8Q', '159', 'Maldives'],
  ['9N', '369', 'Nepal'],
  ['A5', '306', 'Bhutan'],
  ['S2', '305', 'Bangladesh'],
  ['AP', '372', 'Pakistan'],
  ['YA', '3', 'Afghanistan'],
  ['EP', '330', 'Iran'], ['EQ', '330', 'Iran'],
  ['YI', '333', 'Iraq'],
  ['UN', '130', 'Kazakhstan'], ['UO', '130', 'Kazakhstan'], ['UP', '130', 'Kazakhstan'], ['UQ', '130', 'Kazakhstan'],
  ['EX', '135', 'Kyrgyzstan'],
  ['EY', '262', 'Tajikistan'],
  ['EZ', '280', 'Turkmenistan'],
  ['UK', '292', 'Uzbekistan'],
  ['4J', '18', 'Azerbaijan'], ['4K', '18', 'Azerbaijan'],
  ['4L', '75', 'Georgia'],
  ['EK', '14', 'Armenia'],

  // Middle East
  ['A4', '370', 'Oman'],
  ['A6', '391', 'UAE'],
  ['A7', '376', 'Qatar'],
  ['A9', '304', 'Bahrain'],
  ['9K', '348', 'Kuwait'],
  ['HZ', '378', 'Saudi Arabia'], ['7Z', '378', 'Saudi Arabia'], ['8Z', '378', 'Saudi Arabia'],
  ['7O', '492', 'Yemen'],
  ['JY', '342', 'Jordan'],
  ['OD', '354', 'Lebanon'],
  ['YK', '384', 'Syria'],
  ['4X', '336', 'Israel'], ['4Z', '336', 'Israel'],
  ['E4', '510', 'Palestine'],
  ['5B', '215', 'Cyprus'], ['C4', '215', 'Cyprus'], ['P3', '215', 'Cyprus'], ['H2', '215', 'Cyprus'],
  ['TA', '390', 'Turkey'], ['TB', '390', 'Turkey'], ['TC', '390', 'Turkey'], ['YM', '390', 'Turkey'],

  // Oceania / Pacific
  ['VK9C', '38', 'Cocos (Keeling)'], ['VK9L', '147', 'Lord Howe I.'],
  ['VK9N', '189', 'Norfolk I.'], ['VK9X', '35', 'Christmas I.'],
  ['VK9M', '171', 'Mellish Reef'], ['VK9W', '303', 'Willis I.'],
  ['VK0M', '153', 'Macquarie I.'], ['VK0H', '111', 'Heard I.'],
  ['VK', '150', 'Australia'], ['AX', '150', 'Australia'], ['VJ', '150', 'Australia'], ['VL', '150', 'Australia'],
  ['ZL7', '34', 'Chatham Is.'], ['ZL8', '133', 'Kermadec Is.'], ['ZL9', '16', 'Subantarctic Is.'],
  ['ZL', '170', 'New Zealand'], ['ZM', '170', 'New Zealand'],
  ['P2', '163', 'Papua New Guinea'],
  ['FK', '162', 'New Caledonia'], ['TX', '162', 'New Caledonia'],
  ['FO', '175', 'French Polynesia'],
  ['3D2', '176', 'Fiji'],
  ['5W', '190', 'Samoa'],
  ['A3', '160', 'Tonga'],
  ['E5', '191', 'N. Cook Is.'],
  ['YJ', '158', 'Vanuatu'],
  ['H44', '185', 'Solomon Is.'], ['H40', '507', 'Temotu'],
  ['V6', '173', 'Micronesia'],
  ['V7', '168', 'Marshall Is.'],
  ['T8', '22', 'Palau'],
  ['T2', '282', 'Tuvalu'],
  ['T30', '301', 'W. Kiribati'], ['T31', '31', 'C. Kiribati'], ['T32', '48', 'E. Kiribati'], ['T33', '490', 'Banaba'],
  ['C2', '157', 'Nauru'],
  ['ZK3', '270', 'Tokelau'],
  ['E6', '188', 'Niue'],
  ['FW', '297', 'Wallis & Futuna'],
  ['KH0', '166', 'Mariana Is.'], ['AH0', '166', 'Mariana Is.'], ['NH0', '166', 'Mariana Is.'], ['WH0', '166', 'Mariana Is.'],
  ['KH2', '103', 'Guam'], ['AH2', '103', 'Guam'], ['NH2', '103', 'Guam'], ['WH2', '103', 'Guam'],
  ['KH6', '110', 'Hawaii'], ['AH6', '110', 'Hawaii'], ['NH6', '110', 'Hawaii'], ['WH6', '110', 'Hawaii'],
  ['KH7', '110', 'Hawaii'], ['KH8', '9', 'American Samoa'], ['KH9', '297', 'Wake I.'],

  // North America
  ['KL7', '6', 'Alaska'], ['AL7', '6', 'Alaska'], ['NL7', '6', 'Alaska'], ['WL7', '6', 'Alaska'],
  ['KL', '6', 'Alaska'], ['AL', '6', 'Alaska'], ['NL', '6', 'Alaska'], ['WL', '6', 'Alaska'],
  ['KP2', '285', 'US Virgin Is.'], ['NP2', '285', 'US Virgin Is.'], ['WP2', '285', 'US Virgin Is.'],
  ['KP4', '202', 'Puerto Rico'], ['NP4', '202', 'Puerto Rico'], ['WP4', '202', 'Puerto Rico'],
  ['KP3', '202', 'Puerto Rico'], ['NP3', '202', 'Puerto Rico'], ['WP3', '202', 'Puerto Rico'],
  ['K', '291', 'USA'], ['W', '291', 'USA'], ['N', '291', 'USA'],
  ['AA', '291', 'USA'], ['AB', '291', 'USA'], ['AC', '291', 'USA'], ['AD', '291', 'USA'],
  ['AE', '291', 'USA'], ['AF', '291', 'USA'], ['AG', '291', 'USA'], ['AI', '291', 'USA'],
  ['AJ', '291', 'USA'], ['AK', '291', 'USA'],
  ['VE', '1', 'Canada'], ['VA', '1', 'Canada'], ['VO', '1', 'Canada'], ['VY', '1', 'Canada'],
  ['VB', '1', 'Canada'], ['VC', '1', 'Canada'], ['VD', '1', 'Canada'], ['VF', '1', 'Canada'],
  ['VG', '1', 'Canada'], ['VX', '1', 'Canada'], ['XJ', '1', 'Canada'], ['XK', '1', 'Canada'],
  ['XL', '1', 'Canada'], ['XM', '1', 'Canada'], ['XN', '1', 'Canada'], ['XO', '1', 'Canada'],
  ['CF', '1', 'Canada'], ['CG', '1', 'Canada'], ['CH', '1', 'Canada'], ['CI', '1', 'Canada'],
  ['CJ', '1', 'Canada'], ['CK', '1', 'Canada'], ['CY0', '211', 'Sable I.'], ['CY9', '252', 'St. Paul I.'],
  ['FP', '277', 'St. Pierre & Miquelon'],
  ['OX', '237', 'Greenland'], ['XP', '237', 'Greenland'],
  ['XE', '50', 'Mexico'], ['XF', '50', 'Mexico'], ['4A', '50', 'Mexico'], ['4B', '50', 'Mexico'],
  ['4C', '50', 'Mexico'], ['6D', '50', 'Mexico'], ['6E', '50', 'Mexico'], ['6F', '50', 'Mexico'],

  // Central America & Caribbean
  ['V3', '66', 'Belize'],
  ['TG', '76', 'Guatemala'],
  ['YS', '74', 'El Salvador'],
  ['HR', '80', 'Honduras'], ['HQ', '80', 'Honduras'],
  ['YN', '86', 'Nicaragua'], ['H7', '86', 'Nicaragua'],
  ['TI', '308', 'Costa Rica'], ['TE', '308', 'Costa Rica'],
  ['HP', '88', 'Panama'], ['HO', '88', 'Panama'], ['3E', '88', 'Panama'], ['3F', '88', 'Panama'],
  ['CM', '70', 'Cuba'], ['CO', '70', 'Cuba'], ['CL', '70', 'Cuba'], ['T4', '70', 'Cuba'],
  ['6Y', '82', 'Jamaica'],
  ['HI', '72', 'Dominican Rep.'],
  ['HH', '78', 'Haiti'],
  ['C6', '60', 'Bahamas'],
  ['VP9', '64', 'Bermuda'],
  ['ZF', '69', 'Cayman Is.'],
  ['VP5', '89', 'Turks & Caicos'],
  ['VP2E', '12', 'Anguilla'], ['VP2M', '96', 'Montserrat'], ['VP2V', '65', 'British Virgin Is.'],
  ['V2', '94', 'Antigua & Barbuda'],
  ['V4', '249', 'St. Kitts & Nevis'],
  ['J3', '77', 'Grenada'], ['J6', '97', 'St. Lucia'], ['J7', '95', 'Dominica'], ['J8', '98', 'St. Vincent'],
  ['8P', '62', 'Barbados'],
  ['9Y', '90', 'Trinidad & Tobago'], ['9Z', '90', 'Trinidad & Tobago'],
  ['FG', '79', 'Guadeloupe'], ['FM', '84', 'Martinique'], ['FS', '213', 'Saint Martin'], ['FJ', '516', 'St. Barthelemy'],
  ['P4', '91', 'Aruba'],
  ['PJ2', '517', 'Curacao'], ['PJ4', '520', 'Bonaire'], ['PJ5', '519', 'Saba & St. Eustatius'], ['PJ7', '518', 'Sint Maarten'],

  // South America
  ['PY0F', '56', 'Fernando de Noronha'], ['PY0S', '253', 'St. Peter & Paul'], ['PY0T', '273', 'Trindade'],
  ['PY', '108', 'Brazil'], ['PP', '108', 'Brazil'], ['PQ', '108', 'Brazil'], ['PR', '108', 'Brazil'],
  ['PS', '108', 'Brazil'], ['PT', '108', 'Brazil'], ['PU', '108', 'Brazil'], ['PV', '108', 'Brazil'],
  ['PW', '108', 'Brazil'], ['PX', '108', 'Brazil'], ['ZV', '108', 'Brazil'], ['ZW', '108', 'Brazil'],
  ['ZX', '108', 'Brazil'], ['ZY', '108', 'Brazil'], ['ZZ', '108', 'Brazil'],
  ['LU', '100', 'Argentina'], ['LO', '100', 'Argentina'], ['LP', '100', 'Argentina'], ['LQ', '100', 'Argentina'],
  ['LR', '100', 'Argentina'], ['LS', '100', 'Argentina'], ['LT', '100', 'Argentina'], ['LV', '100', 'Argentina'],
  ['LW', '100', 'Argentina'], ['AY', '100', 'Argentina'], ['AZ', '100', 'Argentina'], ['L2', '100', 'Argentina'],
  ['CE0Y', '47', 'Easter I.'], ['CE0Z', '125', 'Juan Fernandez'],
  ['CE', '112', 'Chile'], ['CA', '112', 'Chile'], ['CB', '112', 'Chile'], ['CC', '112', 'Chile'], ['CD', '112', 'Chile'], ['XQ', '112', 'Chile'],
  ['CX', '144', 'Uruguay'], ['CV', '144', 'Uruguay'], ['CW', '144', 'Uruguay'],
  ['ZP', '132', 'Paraguay'],
  ['CP', '104', 'Bolivia'],
  ['OA', '136', 'Peru'], ['OB', '136', 'Peru'], ['OC', '136', 'Peru'],
  ['HC8', '71', 'Galapagos Is.'], ['HD8', '71', 'Galapagos Is.'],
  ['HC', '120', 'Ecuador'], ['HD', '120', 'Ecuador'],
  ['HK0', '216', 'San Andres'], ['HK', '116', 'Colombia'], ['HJ', '116', 'Colombia'], ['5J', '116', 'Colombia'], ['5K', '116', 'Colombia'],
  ['YV', '148', 'Venezuela'], ['YW', '148', 'Venezuela'], ['YX', '148', 'Venezuela'], ['YY', '148', 'Venezuela'], ['4M', '148', 'Venezuela'],
  ['8R', '129', 'Guyana'],
  ['PZ', '140', 'Suriname'],
  ['FY', '63', 'French Guiana'],
  ['VP8', '141', 'Falkland Is.'],

  // Europe
  ['G', '223', 'England'], ['M', '223', 'England'], ['2E', '223', 'England'],
  ['GM', '279', 'Scotland'], ['MM', '279', 'Scotland'], ['2M', '279', 'Scotland'],
  ['GW', '294', 'Wales'], ['MW', '294', 'Wales'], ['2W', '294', 'Wales'],
  ['GI', '265', 'N. Ireland'], ['MI', '265', 'N. Ireland'], ['2I', '265', 'N. Ireland'],
  ['GD', '114', 'Isle of Man'], ['MD', '114', 'Isle of Man'], ['2D', '114', 'Isle of Man'],
  ['GJ', '122', 'Jersey'], ['MJ', '122', 'Jersey'], ['2J', '122', 'Jersey'],
  ['GU', '106', 'Guernsey'], ['MU', '106', 'Guernsey'], ['2U', '106', 'Guernsey'],
  ['EI', '245', 'Ireland'], ['EJ', '245', 'Ireland'],
  ['F', '227', 'France'], ['TM', '227', 'France'], ['TO', '227', 'France'], ['HW', '227', 'France'],
  ['TK', '214', 'Corsica'],
  ['DL', '230', 'Germany'], ['DA', '230', 'Germany'], ['DB', '230', 'Germany'], ['DC', '230', 'Germany'],
  ['DD', '230', 'Germany'], ['DE', '230', 'Germany'], ['DF', '230', 'Germany'], ['DG', '230', 'Germany'],
  ['DH', '230', 'Germany'], ['DI', '230', 'Germany'], ['DJ', '230', 'Germany'], ['DK', '230', 'Germany'],
  ['DM', '230', 'Germany'], ['DN', '230', 'Germany'], ['DO', '230', 'Germany'], ['DP', '230', 'Germany'],
  ['DQ', '230', 'Germany'], ['DR', '230', 'Germany'],
  ['PA', '263', 'Netherlands'], ['PB', '263', 'Netherlands'], ['PC', '263', 'Netherlands'],
  ['PD', '263', 'Netherlands'], ['PE', '263', 'Netherlands'], ['PF', '263', 'Netherlands'],
  ['PG', '263', 'Netherlands'], ['PH', '263', 'Netherlands'], ['PI', '263', 'Netherlands'],
  ['ON', '209', 'Belgium'], ['OO', '209', 'Belgium'], ['OP', '209', 'Belgium'], ['OQ', '209', 'Belgium'],
  ['OR', '209', 'Belgium'], ['OS', '209', 'Belgium'], ['OT', '209', 'Belgium'],
  ['LX', '254', 'Luxembourg'],
  ['HB0', '251', 'Liechtenstein'], ['HB', '287', 'Switzerland'], ['HE', '287', 'Switzerland'],
  ['OE', '206', 'Austria'],
  ['IS0', '225', 'Sardinia'], ['IM0', '225', 'Sardinia'],
  ['I', '248', 'Italy'], ['IK', '248', 'Italy'], ['IZ', '248', 'Italy'], ['IU', '248', 'Italy'],
  ['IW', '248', 'Italy'], ['IN3', '248', 'Italy'], ['IT9', '248', 'Italy'], ['II', '248', 'Italy'],
  ['EA6', '21', 'Balearic Is.'], ['EB6', '21', 'Balearic Is.'], ['EC6', '21', 'Balearic Is.'],
  ['EA8', '29', 'Canary Is.'], ['EB8', '29', 'Canary Is.'], ['EC8', '29', 'Canary Is.'],
  ['EA9', '32', 'Ceuta & Melilla'], ['EB9', '32', 'Ceuta & Melilla'],
  ['EA', '281', 'Spain'], ['EB', '281', 'Spain'], ['EC', '281', 'Spain'], ['ED', '281', 'Spain'],
  ['EE', '281', 'Spain'], ['EF', '281', 'Spain'], ['EG', '281', 'Spain'], ['EH', '281', 'Spain'],
  ['AM', '281', 'Spain'], ['AN', '281', 'Spain'], ['AO', '281', 'Spain'],
  ['CT3', '256', 'Madeira Is.'], ['CR3', '256', 'Madeira Is.'], ['CQ3', '256', 'Madeira Is.'],
  ['CU', '149', 'Azores'],
  ['CT', '272', 'Portugal'], ['CR', '272', 'Portugal'], ['CS', '272', 'Portugal'], ['CQ', '272', 'Portugal'],
  ['C3', '203', 'Andorra'],
  ['ZB2', '233', 'Gibraltar'],
  ['3A', '260', 'Monaco'],
  ['T7', '278', 'San Marino'],
  ['HV', '295', 'Vatican'],
  ['9H', '257', 'Malta'],
  ['OZ', '221', 'Denmark'], ['OU', '221', 'Denmark'], ['OV', '221', 'Denmark'], ['5P', '221', 'Denmark'], ['5Q', '221', 'Denmark'],
  ['OY', '222', 'Faroe Is.'],
  ['TF', '242', 'Iceland'],
  ['LA', '266', 'Norway'], ['LB', '266', 'Norway'], ['LC', '266', 'Norway'], ['LD', '266', 'Norway'],
  ['LE', '266', 'Norway'], ['LF', '266', 'Norway'], ['LG', '266', 'Norway'], ['LH', '266', 'Norway'],
  ['LI', '266', 'Norway'], ['LJ', '266', 'Norway'], ['LK', '266', 'Norway'], ['LL', '266', 'Norway'],
  ['LM', '266', 'Norway'], ['LN', '266', 'Norway'],
  ['JW', '259', 'Svalbard'], ['JX', '118', 'Jan Mayen'],
  ['SM', '284', 'Sweden'], ['SA', '284', 'Sweden'], ['SB', '284', 'Sweden'], ['SC', '284', 'Sweden'],
  ['SD', '284', 'Sweden'], ['SE', '284', 'Sweden'], ['SF', '284', 'Sweden'], ['SG', '284', 'Sweden'],
  ['SH', '284', 'Sweden'], ['SI', '284', 'Sweden'], ['SJ', '284', 'Sweden'], ['SK', '284', 'Sweden'],
  ['SL', '284', 'Sweden'], ['7S', '284', 'Sweden'], ['8S', '284', 'Sweden'],
  ['OH0', '5', 'Aland Is.'], ['OJ0', '167', 'Market Reef'],
  ['OH', '224', 'Finland'], ['OF', '224', 'Finland'], ['OG', '224', 'Finland'], ['OI', '224', 'Finland'],
  ['ES', '52', 'Estonia'],
  ['YL', '145', 'Latvia'],
  ['LY', '146', 'Lithuania'],
  ['SP', '269', 'Poland'], ['SN', '269', 'Poland'], ['SO', '269', 'Poland'], ['SQ', '269', 'Poland'],
  ['SR', '269', 'Poland'], ['3Z', '269', 'Poland'], ['HF', '269', 'Poland'],
  ['OK', '503', 'Czech Rep.'], ['OL', '503', 'Czech Rep.'],
  ['OM', '504', 'Slovakia'],
  ['HA', '239', 'Hungary'], ['HG', '239', 'Hungary'],
  ['YO', '275', 'Romania'], ['YP', '275', 'Romania'], ['YQ', '275', 'Romania'], ['YR', '275', 'Romania'],
  ['LZ', '212', 'Bulgaria'],
  ['SV5', '45', 'Dodecanese'], ['SV9', '40', 'Crete'], ['SV/A', '180', 'Mount Athos'],
  ['SV', '236', 'Greece'], ['SW', '236', 'Greece'], ['SX', '236', 'Greece'], ['SY', '236', 'Greece'], ['SZ', '236', 'Greece'], ['J4', '236', 'Greece'],
  ['YU', '296', 'Serbia'], ['YT', '296', 'Serbia'],
  ['9A', '497', 'Croatia'],
  ['S5', '499', 'Slovenia'],
  ['E7', '501', 'Bosnia-Herz.'],
  ['4O', '514', 'Montenegro'],
  ['Z3', '502', 'N. Macedonia'],
  ['Z6', '522', 'Kosovo'],
  ['ZA', '7', 'Albania'],
  ['ER', '179', 'Moldova'],
  ['EU', '27', 'Belarus'], ['EV', '27', 'Belarus'], ['EW', '27', 'Belarus'],
  ['UR', '288', 'Ukraine'], ['US', '288', 'Ukraine'], ['UT', '288', 'Ukraine'], ['UU', '288', 'Ukraine'],
  ['UV', '288', 'Ukraine'], ['UW', '288', 'Ukraine'], ['UX', '288', 'Ukraine'], ['UY', '288', 'Ukraine'],
  ['UZ', '288', 'Ukraine'], ['EM', '288', 'Ukraine'], ['EN', '288', 'Ukraine'], ['EO', '288', 'Ukraine'],

  // Russia (Kaliningrad #126, Asiatic Russia #15, European Russia #54)
  ['UA2', '126', 'Kaliningrad'], ['RA2', '126', 'Kaliningrad'], ['RN2', '126', 'Kaliningrad'], ['RK2', '126', 'Kaliningrad'], ['R2', '126', 'Kaliningrad'],
  ['UA9', '15', 'Asiatic Russia'], ['UA0', '15', 'Asiatic Russia'], ['UB9', '15', 'Asiatic Russia'], ['UB0', '15', 'Asiatic Russia'],
  ['UC9', '15', 'Asiatic Russia'], ['UC0', '15', 'Asiatic Russia'], ['UD9', '15', 'Asiatic Russia'], ['UD0', '15', 'Asiatic Russia'],
  ['UE9', '15', 'Asiatic Russia'], ['UE0', '15', 'Asiatic Russia'], ['UF9', '15', 'Asiatic Russia'], ['UF0', '15', 'Asiatic Russia'],
  ['UG9', '15', 'Asiatic Russia'], ['UG0', '15', 'Asiatic Russia'], ['UH9', '15', 'Asiatic Russia'], ['UH0', '15', 'Asiatic Russia'],
  ['UI9', '15', 'Asiatic Russia'], ['UI0', '15', 'Asiatic Russia'],
  ['RA9', '15', 'Asiatic Russia'], ['RA0', '15', 'Asiatic Russia'], ['RC9', '15', 'Asiatic Russia'], ['RC0', '15', 'Asiatic Russia'],
  ['RD9', '15', 'Asiatic Russia'], ['RD0', '15', 'Asiatic Russia'], ['RE9', '15', 'Asiatic Russia'], ['RE0', '15', 'Asiatic Russia'],
  ['RF9', '15', 'Asiatic Russia'], ['RF0', '15', 'Asiatic Russia'], ['RG9', '15', 'Asiatic Russia'], ['RG0', '15', 'Asiatic Russia'],
  ['RJ9', '15', 'Asiatic Russia'], ['RJ0', '15', 'Asiatic Russia'], ['RK9', '15', 'Asiatic Russia'], ['RK0', '15', 'Asiatic Russia'],
  ['RL9', '15', 'Asiatic Russia'], ['RL0', '15', 'Asiatic Russia'], ['RM9', '15', 'Asiatic Russia'], ['RM0', '15', 'Asiatic Russia'],
  ['RN9', '15', 'Asiatic Russia'], ['RN0', '15', 'Asiatic Russia'], ['RO9', '15', 'Asiatic Russia'], ['RO0', '15', 'Asiatic Russia'],
  ['RQ9', '15', 'Asiatic Russia'], ['RQ0', '15', 'Asiatic Russia'], ['RT9', '15', 'Asiatic Russia'], ['RT0', '15', 'Asiatic Russia'],
  ['RU9', '15', 'Asiatic Russia'], ['RU0', '15', 'Asiatic Russia'], ['RV9', '15', 'Asiatic Russia'], ['RV0', '15', 'Asiatic Russia'],
  ['RW9', '15', 'Asiatic Russia'], ['RW0', '15', 'Asiatic Russia'], ['RX9', '15', 'Asiatic Russia'], ['RX0', '15', 'Asiatic Russia'],
  ['RY9', '15', 'Asiatic Russia'], ['RY0', '15', 'Asiatic Russia'], ['RZ9', '15', 'Asiatic Russia'], ['RZ0', '15', 'Asiatic Russia'],
  ['R9', '15', 'Asiatic Russia'], ['R0', '15', 'Asiatic Russia'], ['R8', '15', 'Asiatic Russia'],
  ['UA', '54', 'European Russia'], ['UB', '54', 'European Russia'], ['UC', '54', 'European Russia'],
  ['UD', '54', 'European Russia'], ['UE', '54', 'European Russia'], ['UF', '54', 'European Russia'],
  ['UG', '54', 'European Russia'], ['UH', '54', 'European Russia'], ['UI', '54', 'European Russia'],
  ['R', '54', 'European Russia'],

  // Africa & Indian Ocean
  ['ZS', '462', 'South Africa'], ['ZR', '462', 'South Africa'], ['ZT', '462', 'South Africa'], ['ZU', '462', 'South Africa'],
  ['V5', '464', 'Namibia'],
  ['A2', '402', 'Botswana'],
  ['Z2', '452', 'Zimbabwe'],
  ['9J', '482', 'Zambia'],
  ['7Q', '440', 'Malawi'],
  ['C9', '181', 'Mozambique'],
  ['5Z', '430', 'Kenya'],
  ['5H', '470', 'Tanzania'],
  ['5X', '286', 'Uganda'],
  ['ET', '53', 'Ethiopia'],
  ['SU', '478', 'Egypt'],
  ['5A', '436', 'Libya'],
  ['3V', '474', 'Tunisia'], ['TS', '474', 'Tunisia'],
  ['7X', '400', 'Algeria'],
  ['CN', '446', 'Morocco'], ['5C', '446', 'Morocco'],
  ['D4', '409', 'Cape Verde'],
  ['6W', '456', 'Senegal'],
  ['9G', '424', 'Ghana'],
  ['5N', '450', 'Nigeria'],
  ['TR', '420', 'Gabon'],
  ['D2', '401', 'Angola'],
  ['5R', '438', 'Madagascar'],
  ['3B8', '165', 'Mauritius'], ['3B9', '207', 'Rodriguez I.'],
  ['FR', '453', 'Reunion I.'], ['FH', '169', 'Mayotte'],
  ['S7', '379', 'Seychelles'],
  ['ZD7', '250', 'St. Helena'], ['ZD8', '205', 'Ascension I.'], ['ZD9', '274', 'Tristan da Cunha'],
  ['3Y', '24', 'Bouvet'], ['RI1AN', '13', 'Antarctica'], ['KC4', '13', 'Antarctica'],
];

const PREFIX_MAP = new Map<string, DxccEntity>();
const ENTITY_NAME_BY_CODE = new Map<string, string>();
let MAX_PREFIX_LEN = 1;

for (const [prefix, code, name] of DXCC_PREFIX_TABLE) {
  const key = prefix.toUpperCase();
  PREFIX_MAP.set(key, { code, name });
  if (!ENTITY_NAME_BY_CODE.has(code)) {
    ENTITY_NAME_BY_CODE.set(code, name);
  }
  if (key.length > MAX_PREFIX_LEN) {
    MAX_PREFIX_LEN = key.length;
  }
}

const PORTABLE_SUFFIXES = new Set([
  'P', 'M', 'MM', 'AM', 'QRP', 'QRPP', 'B', 'A', 'LH', 'R', 'T', 'AG', 'AE', 'KT',
]);

/**
 * Strips angle brackets (<CALL>) and selects the entity-determining portion of compound callsigns
 * (e.g., EA8/DL1ABC -> EA8, JA1ABC/P -> JA1ABC).
 */
export function normalizeCallsign(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/^<|>$/g, '');
  if (!cleaned) return '';
  if (!cleaned.includes('/')) return cleaned;

  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length < 2) return parts[0] || '';

  // For standard base call identification (for worked-call B4 matching), pick the longest non-suffix part
  const nonSuffix = parts.filter((p) => !PORTABLE_SUFFIXES.has(p) && !/^\d$/.test(p));
  if (nonSuffix.length === 0) return parts[0];
  return nonSuffix.reduce((a, b) => (b.length > a.length ? b : a), nonSuffix[0]);
}

function extractEntityPrefixCandidate(rawCall: string): string {
  const cleaned = rawCall.trim().toUpperCase().replace(/^<|>$/g, '');
  if (!cleaned.includes('/')) return cleaned;

  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length < 2) return parts[0] || '';

  const [first, second] = parts;
  // If second part is a portable modifier (/P, /M, /QRP, /7), use first part
  if (PORTABLE_SUFFIXES.has(second) || /^\d$/.test(second)) {
    return first;
  }
  // Otherwise, the shorter part is typically the operating country prefix (e.g. EA8/DL1ABC or DL1ABC/EA8)
  return first.length <= second.length ? first : second;
}

export function lookupDxccByCall(rawCall: string): DxccEntity | null {
  const candidate = extractEntityPrefixCandidate(rawCall);
  if (!candidate) return null;

  const maxLen = Math.min(MAX_PREFIX_LEN, candidate.length);
  for (let len = maxLen; len >= 1; len--) {
    const prefix = candidate.slice(0, len);
    const hit = PREFIX_MAP.get(prefix);
    if (hit) return hit;
  }
  return null;
}

export function getDxccNameByCode(code: string): string | null {
  return ENTITY_NAME_BY_CODE.get(code.trim()) ?? null;
}
