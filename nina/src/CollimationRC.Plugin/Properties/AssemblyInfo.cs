using System.Reflection;
using System.Runtime.InteropServices;

// Plugin manifest (read by NINA's PluginBase). The GUID must never change.
[assembly: Guid("316be206-c376-4da5-b13c-0ef32e2d939a")]
[assembly: AssemblyTitle("RC-Kollimation")]
[assembly: AssemblyDescription("Collimates Ritchey-Chrétien telescopes (primary, secondary and camera tilt) from defocused stars in the live image.")]
[assembly: AssemblyCompany("NeutraleNull")]
[assembly: AssemblyProduct("RC-Kollimation")]
[assembly: AssemblyCopyright("Copyright © 2026 NeutraleNull, GPL-3.0")]
// AssemblyVersion / FileVersion come from the MSBuild property Version (release: -p:Version=x.y.z)
[assembly: ComVisible(false)]
[assembly: AssemblyMetadata("MinimumApplicationVersion", "3.2.0.9001")]
[assembly: AssemblyMetadata("License", "GPL-3.0")]
[assembly: AssemblyMetadata("LicenseURL", "https://www.gnu.org/licenses/gpl-3.0.html")]
[assembly: AssemblyMetadata("Repository", "https://github.com/NeutraleNull/RC-Star-Collimation-Aid")]
[assembly: AssemblyMetadata("Homepage", "https://neutralenull.github.io/RC-Star-Collimation-Aid/")]
[assembly: AssemblyMetadata("Tags", "Collimation,Ritchey-Chretien,RC,Kollimation,Donut,Astigmatism")]
// Shown in N.I.N.A.'s plugin list (markdown); English for the international audience, the panel itself is English or German.
[assembly: AssemblyMetadata("LongDescription", @"Measures from inside- and/or outside-focus donuts across the whole field of a Ritchey-Chrétien telescope:

- the field-constant coma (both mirrors),
- where the astigmatism pattern is centred, and its two zeros (an RC that is free of coma in the centre can still be miscollimated),
- the tilt of the image plane (camera / tilter and secondary),
- what collimation cannot fix: a pinched or astigmatic mirror, a flattener at the wrong distance.

From these it works out screw turns in degrees for the primary, the secondary and the camera tilter, updated live.

- With a focuser, the plugin moves to both sides of focus by itself; without one, it reads the focus side from the image.
- Shake protection discards frames while the screws are being turned and measures again afterwards.
- A measurement assistant suggests defocus and exposure.
- An HTTP interface allows control from a tablet (e.g. Touch 'N' Stars). It runs beside the Newton collimation plugin.

The panel follows N.I.N.A.'s language (English or German).

**Test version:** please send feedback through the issues in the repository.")]
