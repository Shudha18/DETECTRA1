const geocodingService = require('../services/geocoding.service');
const { sendSuccess } = require('../utils/response');

/**
 * Reverse geocode a coordinate obtained from the user's own device.
 *
 * "Not configured" and "no address for this point" are NOT HTTP errors: they
 * are outcomes the client must render honestly. Only an unexpected server
 * fault becomes a 5xx, via next(error).
 */
exports.reverseGeocode = async (req, res, next) => {
  try {
    const data = await geocodingService.reverseGeocode({
      lat: Number(req.query.lat),
      lng: Number(req.query.lng),
    });
    const message = data.ok
      ? 'Address lookup completed'
      : 'Address lookup unavailable';
    return sendSuccess(res, data, message);
  } catch (error) {
    next(error);
  }
};
