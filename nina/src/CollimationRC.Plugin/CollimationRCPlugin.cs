using System.ComponentModel.Composition;
using NINA.Plugin;
using NINA.Plugin.Interfaces;
using NINA.Profile.Interfaces;

namespace CollimationRC.Plugin;

/// <summary>Plugin manifest. Name/version/description come from Properties/AssemblyInfo.cs.
/// The options page DataTemplate is keyed "RC-Kollimation_Options" (Views/Templates.xaml).</summary>
[Export(typeof(IPluginManifest))]
public class CollimationRCPlugin : PluginBase {
    [ImportingConstructor]
    public CollimationRCPlugin(IProfileService profileService) {
        Settings = new PluginSettings(profileService);
    }

    public PluginSettings Settings { get; }
}
