'use strict';
/** Allowed values shared by validation and the API. Labels live in the frontend. */
module.exports = {
  ROLES: ['farmer', 'supervisor', 'extension_officer'],
  AREA_UNITS: ['acres', 'hectares'],
  CROP_STATUSES: ['planned', 'planted', 'growing', 'ready', 'harvested', 'failed'],
  ACTIVE_CROP_STATUSES: ['planted', 'growing', 'ready'],
  ACTIVITY_CATEGORIES: ['land_preparation', 'planting', 'irrigation', 'fertilizer_application',
    'pesticide_application', 'weeding', 'pruning', 'harvesting', 'other'],
  ACTIVITY_STATUSES: ['pending', 'completed'],
  INPUT_CATEGORIES: ['fertilizer', 'pesticide', 'herbicide', 'seed', 'other'],
  INPUT_UNITS: ['kg', 'g', 'litres', 'ml', 'bags_50kg', 'packets'],
  EXPENSE_CATEGORIES: ['seeds', 'fertilizers', 'pesticides', 'labour', 'irrigation',
    'land_preparation', 'transport', 'equipment', 'other'],
  HARVEST_UNITS: ['kg', 'tonnes', 'bags_90kg'],
  // Expense category used when an input application records a cost.
  INPUT_TO_EXPENSE_CATEGORY: {
    fertilizer: 'fertilizers', pesticide: 'pesticides', herbicide: 'pesticides', seed: 'seeds', other: 'other',
  },
};
