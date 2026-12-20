module.exports = function (config) {
  config.set({
    basePath: '',
    frameworks: ['jasmine', '@angular-devkit/build-angular'],
    plugins: [
      require('karma-jasmine'),
      require('karma-chrome-launcher'),
      require('karma-jasmine-html-reporter'),
      require('karma-coverage'),
      require('@angular-devkit/build-angular/plugins/karma')
    ],
    client: {
      jasmine: {},
      clearContext: false
    },
    jasmineHtmlReporter: {
      suppressAll: true
    },
    coverageReporter: {
      dir: require('path').join(__dirname, './coverage/fluratlas'),
      subdir: '.',
      reporters: [
        { type: 'html' },
        { type: 'text-summary' }
      ]
    },
    reporters: ['progress', 'kjhtml'],
    browsers: ['Chrome'],
    customLaunchers: {
      ChromeHeadlessLocal: { base: 'ChromeHeadless', flags: ['--no-sandbox', '--disable-dev-shm-usage'] },
      ChromeHeadless360: { base: 'ChromeHeadless', flags: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=360,800'] },
      ChromeHeadless390: { base: 'ChromeHeadless', flags: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=390,844'] },
      ChromeHeadless768: { base: 'ChromeHeadless', flags: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=768,1024'] },
      ChromeHeadless1440: { base: 'ChromeHeadless', flags: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=1440,900'] },
      ChromeHeadless1920: { base: 'ChromeHeadless', flags: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=1920,1080'] },
      ChromeHeadlessLandscape: { base: 'ChromeHeadless', flags: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=844,390'] }
    },
    restartOnFileChange: true
  });
};
