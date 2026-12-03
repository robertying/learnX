require File.expand_path('../../learnx_module', File.dirname(__FILE__))

Pod::Spec.new do |s|
  LearnXModule.podspec(s, name: 'LearnXShare', summary: 'Hands files shared through the share extension to JS')
  # Presents the save panel in the window the person is using.
  s.dependency 'LearnXWindows'
end
