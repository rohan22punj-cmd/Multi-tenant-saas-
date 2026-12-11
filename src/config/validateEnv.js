import Joi from 'joi';

const schema = Joi.object({
  PORT: Joi.number().default(3000),
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  MONGODB_URI: Joi.string().uri().required(),
  REDIS_URL: Joi.string().uri().required(),
  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_REFRESH_SECRET: Joi.string().min(32).required().invalid(Joi.ref('JWT_ACCESS_SECRET')),
  // ... other required vars
}).unknown(true);

export const validateEnv = () => {
  const { error, value } = schema.validate(process.env, { abortEarly: false });
  if (error) {
    console.error('Invalid environment variables:');
    error.details.forEach(detail => console.error(`- ${detail.message}`));
    process.exit(1);
  }
  return value;
};
