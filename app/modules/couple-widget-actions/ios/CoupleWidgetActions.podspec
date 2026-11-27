Pod::Spec.new do |s|
  s.name           = 'CoupleWidgetActions'
  s.version        = '1.0.0'
  s.summary        = 'Shared Keychain + App Group bridge for the Quick Heart widget'
  s.description    = 'Writes the scoped widget token to the shared Keychain and display state to the App Group.'
  s.author         = ''
  s.homepage       = 'https://example.com'
  s.license        = { :type => 'UNLICENSED' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'SWIFT_COMPILATION_MODE' => 'wholemodule' }
  s.source_files = "**/*.{h,m,swift}"
end
