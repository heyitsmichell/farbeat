Pod::Spec.new do |s|
  s.name           = 'VideoClip'
  s.version        = '1.0.0'
  s.summary        = 'Trims a chosen video and leaves its location out'
  s.description    = 'Trims a chosen video and leaves its location out'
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
