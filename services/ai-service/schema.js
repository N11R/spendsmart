// Validates the AI's final answer against the InsightsResponse schema in this
// service's openapi.yaml. The same schema documents the API and checks the
// output, so the two can never drift apart.
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');
const Ajv2020 = require('ajv/dist/2020');

const spec = YAML.parse(fs.readFileSync(path.join(__dirname, 'openapi.yaml'), 'utf8'));

// OpenAPI refs look like #/components/schemas/X; Ajv wants them inside $defs
const defs = JSON.parse(JSON.stringify(spec.components.schemas).replaceAll('#/components/schemas/', '#/$defs/'));

const ajv = new Ajv2020({ strict: false, allErrors: true, validateFormats: false });
const validate = ajv.compile({ $defs: defs, $ref: '#/$defs/InsightsResponse' });

// Returns a list of problems, or [] when the response matches the schema
function checkInsightsResponse(body) {
  if (validate(body)) return [];
  return validate.errors.map((e) => `${e.instancePath || 'response'} ${e.message}`);
}

module.exports = { checkInsightsResponse };
