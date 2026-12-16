import {
  ShieldCheckIcon,
  ShieldExclamationIcon,
  MapPinIcon,
  MapIcon,
  ClockIcon,
  TruckIcon,
  PhoneIcon,
  UserIcon,
  UserGroupIcon,
  ExclamationTriangleIcon,
  BellAlertIcon,
  CheckCircleIcon,
  ScaleIcon,
  BuildingOffice2Icon,
  SignalIcon,
  PhoneArrowUpRightIcon,
  ArrowPathIcon,
  ArrowRightIcon,
  CheckIcon,
  XMarkIcon,
  ChevronRightIcon,
  ChevronLeftIcon,
  PaperAirplaneIcon,
  PencilSquareIcon,
  InformationCircleIcon,
  SparklesIcon,
} from '@heroicons/react/24/outline';

/**
 * ONE icon vocabulary for the whole Women Safety experience.
 *
 * Why this file exists
 * --------------------
 * An icon set that drifts is a real accessibility and comprehension problem: the
 * same idea drawn two ways makes people learn two vocabularies, and on a safety
 * screen the cost of a misread symbol is higher than on a settings screen. Every
 * Women Safety screen therefore takes its symbols from here, so there is exactly
 * one place where a symbol choice is made and one place to review it.
 *
 * Every icon here comes from ONE family, `@heroicons/react/24/outline`. There are
 * deliberately no solid variants and no icons from any other library: mixing
 * outline and solid side by side reads as a rendering mistake, and two different
 * outline weights read as two different systems.
 *
 * The requested vocabulary vs. what Heroicons v2.2.0 actually ships
 * ----------------------------------------------------------------
 * The requested list is honoured wherever the installed library has the glyph.
 * Heroicons 2.2.0 does not ship four of the requested names, and inventing a
 * lookalike would defeat the point of one family, so each is mapped to the
 * closest real glyph in the same family:
 *
 *   Shield      -> ShieldCheckIcon     (v2 has no bare "Shield"; this is the
 *                                      service's own mark and is used for it)
 *   Car         -> TruckIcon           (v2.2.0 has no CarIcon; TruckIcon is its
 *                                      only road-vehicle glyph)
 *   Bike        -> no glyph, deliberately (see vehicleFor below)
 *   Siren       -> BellAlertIcon       (v2 renamed/removed SirenIcon)
 *   AlertTriangle -> ExclamationTriangleIcon (v2 renamed it)
 *   Building2   -> BuildingOffice2Icon (v2 renamed it)
 *
 * `vehicleFor` is the interesting one. The library has no bicycle glyph, and
 * drawing a bicycle as a truck would be a small lie on a screen whose whole
 * promise is that it does not misrepresent anything. So a journey that is NOT
 * in a motor vehicle gets no vehicle glyph at all: on foot and by bicycle it
 * shows the person's own icon, and by bus or train it shows a group icon. The
 * written vehicle label always accompanies the icon, so no meaning is ever
 * carried by the symbol alone.
 */

const VEHICLE_GROUPS = {
  motor: ['TWO_WHEELER', 'AUTO_RICKSHAW', 'CAB_PRIVATE', 'TAXI_OPERATOR_APP', 'PRIVATE_CAR'],
  publicTransport: ['BUS', 'METRO_RAIL'],
  onFoot: ['WALK', 'BICYCLE'],
};

/**
 * Icon for a vehicle type, or null when no honest glyph exists.
 * Null is a valid answer and callers must render the text label regardless.
 */
export const vehicleFor = (vehicleType) => {
  if (!vehicleType) return null;
  if (VEHICLE_GROUPS.motor.includes(vehicleType)) return TruckIcon;
  if (VEHICLE_GROUPS.publicTransport.includes(vehicleType)) return UserGroupIcon;
  if (VEHICLE_GROUPS.onFoot.includes(vehicleType)) return UserIcon;
  return null;
};

/** True when the vehicle type is one a vehicle number is meaningful for. */
export const vehicleNumberApplies = (vehicleType) => VEHICLE_GROUPS.motor.includes(vehicleType);

export const SAFETY_ICONS = {
  // Identity and state
  shield: ShieldCheckIcon,
  shieldCheck: ShieldCheckIcon,
  shieldAlert: ShieldExclamationIcon,
  checkCircle: CheckCircleIcon,
  check: CheckIcon,
  close: XMarkIcon,

  // Places and movement
  mapPin: MapPinIcon,
  map: MapIcon,
  navigation: PaperAirplaneIcon, // "on the move" in v2; v2 ships no NavigationIcon
  journeyStart: PaperAirplaneIcon,
  clock: ClockIcon,
  signal: SignalIcon,

  // Emergency
  sos: BellAlertIcon, // the library's siren/alert glyph
  alert: ExclamationTriangleIcon,

  // People and contact
  user: UserIcon,
  users: UserGroupIcon,
  phone: PhoneIcon,
  phoneCall: PhoneArrowUpRightIcon,

  // Institutions
  scale: ScaleIcon,
  building: BuildingOffice2Icon,

  // Navigation affordances
  chevronRight: ChevronRightIcon,
  chevronLeft: ChevronLeftIcon,
  arrowRight: ArrowRightIcon,
  refresh: ArrowPathIcon,
  edit: PencilSquareIcon,
  info: InformationCircleIcon,
  sparkle: SparklesIcon,
};

export default SAFETY_ICONS;
