const functions = require('firebase-functions');

/**
 * Environment configuration validation and management for Firebase Functions
 */

/**
 * Required environment variables for the application
 */
const REQUIRED_ENV_VARS = {
  // Email configuration (required for production)
  EMAIL_CONFIG: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'FROM_EMAIL'],
  // Application URLs
  APP_CONFIG: ['FRONTEND_URL']
};

/**
 * Optional environment variables with defaults
 */
const DEFAULT_ENV_VARS = {
  SMTP_HOST: 'smtp.gmail.com',
  SMTP_PORT: '587',
  FRONTEND_URL: 'http://localhost:3000',
  FROM_EMAIL: 'noreply@teamtaskmanager.com'
};

/**
 * Validate environment configuration
 * @param {boolean} strict - Whether to throw errors for missing required vars
 * @returns {Object} Configuration object with validation results
 */
const validateEnvironmentConfig = (strict = false) => {
  const config = {};
  const errors = [];
  const warnings = [];

  // Get Firebase Functions config
  const functionsConfig = functions.config();
  
  // Check email configuration
  const emailConfig = functionsConfig.email || {};
  
  // Validate email configuration
  const emailVars = REQUIRED_ENV_VARS.EMAIL_CONFIG;
  const hasEmailConfig = emailVars.some(varName => {
    const envKey = varName.toLowerCase();
    const processEnvKey = varName;
    return emailConfig[envKey] || process.env[processEnvKey];
  });

  if (!hasEmailConfig) {
    const message = 'Email configuration missing - email functionality will be disabled';
    if (strict) {
      errors.push(message);
    } else {
      warnings.push(message);
    }
  }

  // Build configuration object
  config.email = {
    host: emailConfig.smtp_host || process.env.SMTP_HOST || DEFAULT_ENV_VARS.SMTP_HOST,
    port: parseInt(emailConfig.smtp_port || process.env.SMTP_PORT || DEFAULT_ENV_VARS.SMTP_PORT),
    user: emailConfig.smtp_user || process.env.SMTP_USER || process.env.EMAIL_USER,
    pass: emailConfig.smtp_pass || process.env.SMTP_PASS || process.env.EMAIL_PASSWORD,
    from: emailConfig.from_email || process.env.FROM_EMAIL || DEFAULT_ENV_VARS.FROM_EMAIL
  };

  config.app = {
    frontendUrl: functionsConfig.app?.frontend_url || process.env.FRONTEND_URL || DEFAULT_ENV_VARS.FRONTEND_URL
  };

  // Validate required app configuration
  if (!config.app.frontendUrl) {
    const message = 'Frontend URL not configured';
    if (strict) {
      errors.push(message);
    } else {
      warnings.push(message);
    }
  }

  // Log validation results
  if (warnings.length > 0) {
    functions.logger.warn('Environment configuration warnings:', { warnings });
  }

  if (errors.length > 0) {
    functions.logger.error('Environment configuration errors:', { errors });
    if (strict) {
      throw new Error(`Environment validation failed: ${errors.join(', ')}`);
    }
  }

  return {
    config,
    isValid: errors.length === 0,
    errors,
    warnings,
    hasEmailConfig: !!config.email.user && !!config.email.pass
  };
};

/**
 * Get validated configuration for email service
 * @returns {Object} Email configuration object
 */
const getEmailConfig = () => {
  const { config, hasEmailConfig } = validateEnvironmentConfig();
  
  if (!hasEmailConfig) {
    functions.logger.warn('Email configuration incomplete - using fallback settings');
  }

  return {
    ...config.email,
    isConfigured: hasEmailConfig
  };
};

/**
 * Get validated configuration for application settings
 * @returns {Object} Application configuration object
 */
const getAppConfig = () => {
  const { config } = validateEnvironmentConfig();
  return config.app;
};

/**
 * Initialize and validate environment on startup
 * Call this during function initialization to validate configuration
 */
const initializeEnvironment = () => {
  functions.logger.info('Initializing environment configuration...');
  
  const validation = validateEnvironmentConfig(false); // Non-strict for startup
  
  if (validation.isValid) {
    functions.logger.info('Environment configuration validated successfully');
  } else {
    functions.logger.warn('Environment configuration has issues but continuing with defaults', {
      errors: validation.errors,
      warnings: validation.warnings
    });
  }

  return validation;
};

/**
 * Get Firebase Functions configuration instructions for deployment
 * @returns {Object} Configuration instructions
 */
const getConfigurationInstructions = () => {
  return {
    message: 'To configure Firebase Functions environment variables, use the following commands:',
    commands: [
      '# Set email configuration',
      'firebase functions:config:set email.smtp_host="smtp.gmail.com"',
      'firebase functions:config:set email.smtp_port="587"',
      'firebase functions:config:set email.smtp_user="your-email@gmail.com"',
      'firebase functions:config:set email.smtp_pass="your-app-password"',
      'firebase functions:config:set email.from_email="noreply@yourapp.com"',
      '',
      '# Set application configuration',
      'firebase functions:config:set app.frontend_url="https://your-app.web.app"',
      '',
      '# Deploy functions with new configuration',
      'firebase deploy --only functions'
    ],
    notes: [
      'Use App Passwords for Gmail SMTP authentication',
      'Environment variables in .env files are used for local development',
      'Firebase Functions config is used for deployed functions',
      'Local development falls back to process.env variables'
    ]
  };
};

module.exports = {
  validateEnvironmentConfig,
  getEmailConfig,
  getAppConfig,
  initializeEnvironment,
  getConfigurationInstructions,
  REQUIRED_ENV_VARS,
  DEFAULT_ENV_VARS
};