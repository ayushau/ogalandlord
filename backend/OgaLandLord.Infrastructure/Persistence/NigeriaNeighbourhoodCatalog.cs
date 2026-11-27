using Microsoft.EntityFrameworkCore;
using OgaLandLord.Application.Common;
using OgaLandLord.Domain.Modules.Lookups;

namespace OgaLandLord.Infrastructure.Persistence;

public sealed record NeighbourhoodSeedEntry(
    string Name,
    string? CityOrAxis = null,
    string? SearchAliases = null);

public static class NigeriaNeighbourhoodCatalog
{
    public static async Task<int> SeedMissingDefaultsAsync(
        IAppDbContext db,
        Guid? onlyStateId = null,
        CancellationToken ct = default)
    {
        var states = await db.NigeriaStates.AsNoTracking().ToListAsync(ct);
        if (states.Count == 0) return 0;

        var statesByCode = states.ToDictionary(s => s.Code, StringComparer.OrdinalIgnoreCase);
        var existingPairs = (await db.NigeriaNeighbourhoods.AsNoTracking()
            .Select(n => new { n.StateId, n.Name })
            .ToListAsync(ct))
            .Select(x => $"{x.StateId}::{x.Name.Trim().ToLowerInvariant()}")
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        var catalog = GetCuratedNeighbourhoodsByStateCode();
        var toInsert = new List<NigeriaNeighbourhood>();

        foreach (var (stateCode, entries) in catalog)
        {
            if (!statesByCode.TryGetValue(stateCode, out var stateEntity))
                continue;
            if (onlyStateId.HasValue && stateEntity.Id != onlyStateId.Value)
                continue;

            int sort = 1;
            foreach (var entry in entries)
            {
                string cleanName = entry.Name.Trim();
                if (string.IsNullOrWhiteSpace(cleanName)) continue;

                string pairKey = $"{stateEntity.Id}::{cleanName.ToLowerInvariant()}";
                if (!existingPairs.Add(pairKey))
                {
                    sort++;
                    continue;
                }

                string aliases = string.IsNullOrWhiteSpace(entry.SearchAliases)
                    ? BuildDefaultAliases(cleanName)
                    : entry.SearchAliases.Trim().ToLowerInvariant();

                toInsert.Add(new NigeriaNeighbourhood
                {
                    StateId = stateEntity.Id,
                    StateCode = stateEntity.Code,
                    StateName = stateEntity.Name,
                    Name = cleanName,
                    CityOrAxis = string.IsNullOrWhiteSpace(entry.CityOrAxis) ? stateEntity.CapitalCity : entry.CityOrAxis.Trim(),
                    SearchAliases = aliases,
                    SortOrder = sort++,
                    IsSystemSeeded = true,
                    IsActive = true
                });
            }
        }

        if (toInsert.Count > 0)
        {
            db.NigeriaNeighbourhoods.AddRange(toInsert);
        }

        return toInsert.Count;
    }

    public static string BuildDefaultAliases(string name)
    {
        var lower = name.Trim().ToLowerInvariant();
        var aliases = new List<string> { lower };
        var withoutParens = System.Text.RegularExpressions.Regex.Replace(lower, @"\s*\([^)]*\)", "").Trim();
        if (!string.IsNullOrWhiteSpace(withoutParens) && !aliases.Contains(withoutParens))
            aliases.Add(withoutParens);
        return string.Join(",", aliases);
    }

    public static IReadOnlyDictionary<string, NeighbourhoodSeedEntry[]> GetCuratedNeighbourhoodsByStateCode() =>
        new Dictionary<string, NeighbourhoodSeedEntry[]>(StringComparer.OrdinalIgnoreCase)
        {
            // =================================================================
            // MAJOR FOCUS 1: LAGOS STATE (LA) — Island, Lekki-Epe, Ikeja & Mainland
            // =================================================================
            ["LA"] = new NeighbourhoodSeedEntry[]
            {
                // Ikoyi & Lagos Island
                new("Banana Island", "Eti-Osa", "banana island,banana island ikoyi"),
                new("Old Ikoyi", "Eti-Osa", "old ikoyi,bourdillon,gerard road,alexander road ikoyi"),
                new("Parkview Estate", "Eti-Osa", "parkview estate,parkview ikoyi,park view estate"),
                new("Osborne Foreshore Estate", "Eti-Osa", "osborne foreshore,osborne phase 1,osborne phase 2,osborne ikoyi"),
                new("Dolphin Estate", "Eti-Osa", "dolphin estate,dolphin ikoyi"),
                new("Falomo", "Eti-Osa", "falomo,awolowo road ikoyi"),
                new("Ikoyi", "Eti-Osa", "ikoyi,southwest ikoyi"),
                new("Marina", "Lagos Island", "marina lagos,cms marina"),
                new("Onikan", "Lagos Island", "onikan"),
                new("Obalende", "Lagos Island", "obalende"),
                new("Adeniji Adele", "Lagos Island", "adeniji adele"),

                // Victoria Island & Oniru
                new("Oniru", "Eti-Osa", "oniru,oniru estate,victoria island extension"),
                new("1004 Estate", "Eti-Osa", "1004 estate,1004 flats,1004 victoria island"),
                new("Dideolu Estate", "Eti-Osa", "dideolu estate,dideolu vi"),
                new("Adeola Odeku", "Eti-Osa", "adeola odeku"),
                new("Ozumba Mbadiwe", "Eti-Osa", "ozumba mbadiwe"),
                new("Ligali Ayorinde", "Eti-Osa", "ligali ayorinde"),
                new("Victoria Island", "Eti-Osa", "victoria island,vi lagos"),

                // Lekki, Chevron, Orchid, VGC & Ajah Corridor (Eti-Osa)
                new("Royal Pine Estate", "Eti-Osa", "royal pine estate,royal pine estates,royal pine"),
                new("Lekki Phase 1", "Eti-Osa", "lekki phase 1,lekki phase i,phase 1 lekki"),
                new("Lekki Right (Marwa)", "Eti-Osa", "lekki right,marwa lekki,oniru marwa"),
                new("Nicon Town", "Eti-Osa", "nicon town,nicon estate lekki"),
                new("Pinnock Beach Estate", "Eti-Osa", "pinnock beach,pinnock beach estate"),
                new("Northern Foreshore Estate", "Eti-Osa", "northern foreshore,northern foreshore chevron"),
                new("Carlton Gate Estate Lekki", "Eti-Osa", "carlton gate lekki,carlton gate chevron"),
                new("Megamound Estate", "Eti-Osa", "megamound estate,lekki county,lekki county homes"),
                new("Victoria Garden City (VGC)", "Eti-Osa", "victoria garden city,vgc,vgc lekki"),
                new("Ikate", "Eti-Osa", "ikate,ikate elegushi,kushenla"),
                new("Osapa London", "Eti-Osa", "osapa london,osapa,osapa lekki"),
                new("Agungi", "Eti-Osa", "agungi,agungi lekki"),
                new("Ologolo", "Eti-Osa", "ologolo,ologolo lekki"),
                new("Igbo Efon", "Eti-Osa", "igbo efon,igboefon"),
                new("Jakande Lekki", "Eti-Osa", "jakande lekki,ilasan"),
                new("Chevron", "Eti-Osa", "chevron,chevron drive,chevron toll,chevron alternative route"),
                new("Orchid", "Eti-Osa", "orchid,orchid road,orchid lekki,ikota villa"),
                new("Ikota", "Eti-Osa", "ikota,ikota gra,oral estate"),
                new("Abraham Adesanya", "Eti-Osa", "abraham adesanya,abraham adesanya estate"),
                new("Thomas Estate", "Eti-Osa", "thomas estate,thomas estate ajah"),
                new("Royal Garden Estate", "Eti-Osa", "royal garden estate,royal gardens ajah"),
                new("Badore", "Eti-Osa", "badore,badore ajah"),
                new("Ogombo", "Eti-Osa", "ogombo,ogombo road"),
                new("Oke-Ira Nla", "Eti-Osa", "oke ira nla,oke-ira ajah"),
                new("Ilaje Ajah", "Eti-Osa", "ilaje ajah"),
                new("Langbasa", "Eti-Osa", "langbasa"),
                new("Ajah", "Eti-Osa", "ajah"),
                new("Lekki", "Eti-Osa", "lekki"),

                // Ibeju-Lekki & Epe Growth Corridor
                new("Sangotedo", "Ibeju-Lekki", "sangotedo,monastery road,monastery sangotedo"),
                new("Abijo GRA", "Ibeju-Lekki", "abijo,abijo gra"),
                new("Awoyaya", "Ibeju-Lekki", "awoyaya,mayfair gardens"),
                new("Bogije", "Ibeju-Lekki", "bogije"),
                new("Lakowe", "Ibeju-Lekki", "lakowe,lakowe lakes,beechwood estate"),
                new("Amen Estate", "Ibeju-Lekki", "amen estate,eleko"),
                new("Eleko", "Ibeju-Lekki", "eleko,eleko beach"),
                new("Akodo", "Ibeju-Lekki", "akodo,ibeju town"),
                new("Alaro City", "Epe", "alaro city"),
                new("Epe", "Epe", "epe,poka epe,mojoda epe,ketu epe"),

                // Ikeja & Kosofe (Maryland / Magodo / Ogudu / Gbagada)
                new("Ikeja GRA", "Ikeja", "ikeja gra,gra ikeja,shonibare estate"),
                new("Allen Avenue", "Ikeja", "allen avenue,allen ikeja"),
                new("Opebi", "Ikeja", "opebi,toyin street"),
                new("Adeniyi Jones", "Ikeja", "adeniyi jones"),
                new("Alausa", "Ikeja", "alausa,cbd ikeja"),
                new("Oregun", "Ikeja", "oregun,agidingbi"),
                new("Omole Phase 1", "Ikeja", "omole phase 1,omole 1,omole estate"),
                new("Omole Phase 2", "Kosofe", "omole phase 2,omole 2"),
                new("Ogba", "Ikeja", "ogba,oke ira ogba"),
                new("Maryland", "Kosofe", "maryland,mende maryland,anthony village"),
                new("Magodo Phase 2 (GRA)", "Kosofe", "magodo phase 2,magodo gra,magodo shangisha,magodo"),
                new("Magodo Phase 1 (Isheri)", "Kosofe", "magodo phase 1,magodo isheri"),
                new("Ogudu GRA", "Kosofe", "ogudu gra,ogudu,ogudu ori oke"),
                new("Gbagada Phase 1", "Kosofe", "gbagada phase 1"),
                new("Gbagada Phase 2", "Kosofe", "gbagada phase 2"),
                new("Medina Estate", "Kosofe", "medina estate,soluyi,ifako gbagada"),
                new("Gbagada", "Kosofe", "gbagada,oworonshoki,millennium estate gbagada"),
                new("Alapere", "Kosofe", "alapere,alapere ketu"),
                new("Ketu", "Kosofe", "ketu,ikosi ketu,mile 12"),
                new("Ojota", "Kosofe", "ojota"),
                new("Ikeja", "Ikeja", "ikeja"),

                // Lagos Mainland, Yaba, Surulere, Shomolu & Mushin
                new("Alagomeji", "Lagos Mainland", "alagomeji,alagomeji yaba"),
                new("Sabo Yaba", "Lagos Mainland", "sabo yaba,onike"),
                new("Akoka", "Lagos Mainland", "akoka,unilag axis"),
                new("Ebute Metta", "Lagos Mainland", "ebute metta,costain,oyingbo"),
                new("Yaba", "Lagos Mainland", "yaba,jibowu,iwaya,abule oja"),
                new("Bode Thomas", "Surulere", "bode thomas"),
                new("Adeniran Ogunsanya", "Surulere", "adeniran ogunsanya"),
                new("Eric Moore", "Surulere", "eric moore"),
                new("Aguda Surulere", "Surulere", "aguda surulere,kilo,masha,ogunlana drive"),
                new("Lawanson", "Surulere", "lawanson,itire,ijesha surulere"),
                new("Iponri", "Surulere", "iponri,ojuelegba"),
                new("Surulere", "Surulere", "surulere"),
                new("Ilupeju", "Mushin", "ilupeju,ilupeju estate,palmgrove,onipanu"),
                new("Shomolu", "Shomolu", "shomolu,somolu,bariga,pedro"),
                new("Mushin", "Mushin", "mushin,idi araba,papa ajao"),

                // Oshodi-Isolo, Amuwo-Odofin & Apapa
                new("Ajao Estate", "Oshodi-Isolo", "ajao estate,airport road lagos"),
                new("Okota", "Oshodi-Isolo", "okota,ago palace,ago palace way,ire akari"),
                new("Isolo", "Oshodi-Isolo", "isolo,jakande isolo,bucknor,ejigbo"),
                new("Oshodi", "Oshodi-Isolo", "oshodi,mafoluku"),
                new("Festac Town", "Amuwo-Odofin", "festac,festac town"),
                new("Amuwo-Odofin GRA", "Amuwo-Odofin", "amuwo odofin,amuwo gra,lakeview estate,raji rasaki,apple junction,mile 2"),
                new("Satellite Town", "Amuwo-Odofin", "satellite town,trade fair"),
                new("Apapa GRA", "Apapa", "apapa gra,apapa,marine beach"),
                new("Ajegunle", "Ajeromi-Ifelodun", "ajegunle,ajeromi"),

                // Agege, Ifako-Ijaiye, Alimosho, Ikorodu, Ojo & Badagry
                new("Oko-Oba", "Agege", "oko oba,abattoir agege,pen cinema,dopemu,agege"),
                new("Iju-Ishaga", "Ifako-Ijaiye", "iju ishaga,ifako ijaiye,fagba,obawole"),
                new("Abule Egba", "Alimosho", "abule egba,ekoro,alagbado,meiran,command"),
                new("Gowon Estate", "Alimosho", "gowon estate,egbeda"),
                new("Ipaja", "Alimosho", "ipaja,shagari estate,baruwa,ayobo"),
                new("Akowonjo", "Alimosho", "akowonjo,shasha,idimu"),
                new("Ikotun", "Alimosho", "ikotun,igando,ijegun,abaraje"),
                new("Ikorodu GRA", "Ikorodu", "ikorodu gra,agric ikorodu,igbogbo,ebony ikorodu,ebute ikorodu,odogunyan,ikorodu"),
                new("Iba Housing Estate", "Ojo", "iba,iba estate,lasu,ojo,okokomaiko"),
                new("Badagry", "Badagry", "badagry,ajara,aradagun,mowo")
            },

            // =================================================================
            // MAJOR FOCUS 2: ABUJA / FCT (FC) — Phases 1–4 & 6 Area Councils
            // =================================================================
            ["FC"] = new NeighbourhoodSeedEntry[]
            {
                // Phase 1 Districts
                new("Maitama", "Abuja Municipal", "maitama,maitama district"),
                new("Maitama II", "Abuja Municipal", "maitama 2,maitama ii,mpape hills"),
                new("Asokoro", "Abuja Municipal", "asokoro,asokoro extension"),
                new("Guzape", "Abuja Municipal", "guzape,guzape hills"),
                new("Wuse 2", "Abuja Municipal", "wuse 2,wuse ii"),
                new("Wuse", "Abuja Municipal", "wuse,wuse zone 1,wuse zone 2,wuse zone 3,wuse zone 4,wuse zone 5,wuse zone 6,wuse zone 7"),
                new("Garki", "Abuja Municipal", "garki,garki area 1,garki area 2,garki area 3,garki area 7,garki area 8,garki area 10,garki area 11"),
                new("Garki 2", "Abuja Municipal", "garki 2,garki ii"),
                new("Central Business District", "Abuja Municipal", "central area abuja,cbd abuja,three arms zone"),
                new("Kukwaba", "Abuja Municipal", "kukwaba"),

                // Phase 2 Districts
                new("Jabi", "Abuja Municipal", "jabi,jabi lake"),
                new("Utako", "Abuja Municipal", "utako"),
                new("Wuye", "Abuja Municipal", "wuye"),
                new("Mabushi", "Abuja Municipal", "mabushi"),
                new("Jahi", "Abuja Municipal", "jahi,jahi gilmore"),
                new("Katampe Extension", "Abuja Municipal", "katampe extension,diplomatic zone katampe"),
                new("Katampe", "Abuja Municipal", "katampe,katampe main"),
                new("Kado", "Abuja Municipal", "kado,kado estate"),
                new("Durumi", "Abuja Municipal", "durumi,american international school axis"),
                new("Gudu", "Abuja Municipal", "gudu"),
                new("Gaduwa", "Abuja Municipal", "gaduwa,gaduwa estate"),
                new("Apo", "Abuja Municipal", "apo,apo dutse,apo resettlement,apo legislative quarters"),
                new("Kaura (Games Village)", "Abuja Municipal", "kaura,games village,duboyi"),
                new("Dakibiyu", "Abuja Municipal", "dakibiyu,wumba"),

                // Phase 3 & Phase 4 Districts
                new("Gwarinpa", "Bwari", "gwarinpa,gwarimpa,1st avenue gwarinpa,3rd avenue gwarinpa,6th avenue gwarinpa"),
                new("Life Camp", "Abuja Municipal", "life camp,lifecamp,mbora,nbora,ochacho life camp"),
                new("Lokogoma", "Abuja Municipal", "lokogoma,sunnyvale,efab lokogoma"),
                new("Galadimawa", "Abuja Municipal", "galadimawa"),
                new("Kabusa", "Abuja Municipal", "kabusa,kabusa garden"),
                new("Karmo", "Abuja Municipal", "karmo,karimo"),
                new("Dape", "Abuja Municipal", "dape,wupa"),
                new("Kafe District", "Abuja Municipal", "kafe,gwarinpa extension"),
                new("Karsana", "Abuja Municipal", "karsana,karsana north,karsana east,renewed hope estate"),
                new("Idu", "Abuja Municipal", "idu,idu industrial,train station idu"),
                new("Kyami", "Abuja Municipal", "kyami,centenary city axis"),

                // Airport Road & Satellite Towns across AMAC, Bwari, Gwagwalada, Kuje, Kwali, Abaji
                new("River Park Estate", "Abuja Municipal", "river park,riverpark airport road"),
                new("Lugbe", "Abuja Municipal", "lugbe,fha lugbe,sabon lugbe,aco estate,trademore lugbe,airport road abuja"),
                new("Chika", "Abuja Municipal", "chika,pyakasa,kuchigoro"),
                new("Dawaki", "Bwari", "dawaki,news engineering dawaki"),
                new("Kubwa", "Bwari", "kubwa,arab road,byazhin,phase 4 kubwa,dutse alhaji"),
                new("Mpape", "Bwari", "mpape"),
                new("Dei-Dei", "Bwari", "dei dei,deidei"),
                new("Bwari Town", "Bwari", "bwari,ushafa"),
                new("Karu", "Abuja Municipal", "karu abuja,fha karu,jikwoyi"),
                new("Nyanya", "Abuja Municipal", "nyanya"),
                new("Kurudu", "Abuja Municipal", "kurudu,orozo,karshi"),
                new("Gwagwalada", "Gwagwalada", "gwagwalada,zuba,giri"),
                new("Kuje", "Kuje", "kuje,pegi kuje"),
                new("Kwali", "Kwali", "kwali,sheda"),
                new("Abaji", "Abaji", "abaji")
            },

            // =================================================================
            // MAJOR FOCUS 3: RIVERS STATE (RV) — Port Harcourt, Obio/Akpor & Hubs
            // =================================================================
            ["RV"] = new NeighbourhoodSeedEntry[]
            {
                // Port Harcourt City & GRAs
                new("Old GRA Port Harcourt", "Port Harcourt", "old gra ph,old gra port harcourt"),
                new("New GRA", "Port Harcourt", "new gra,new gra phase 1,new gra phase 2,new gra phase 3,gra phase 2 ph,port harcourt gra"),
                new("GRA Phase 4", "Obio/Akpor", "gra phase 4,king perez"),
                new("Peter Odili Road", "Port Harcourt", "peter odili,peter odili road"),
                new("Golf Estate", "Port Harcourt", "golf estate ph,rivtaf,rivtaf golf estate"),
                new("Amadi Flats", "Port Harcourt", "amadi flats,old aba road"),
                new("D-Line", "Port Harcourt", "d-line,d line port harcourt,orogbum"),
                new("Trans-Amadi", "Port Harcourt", "trans amadi,trans-amadi,kpansia,ozuoba"),
                new("Eagle Island", "Port Harcourt", "eagle island,agip estate"),
                new("Diobu", "Port Harcourt", "diobu,mile 1,mile 2 ph,mile 3 ph"),
                new("Borokiri", "Port Harcourt", "borokiri,port harcourt township,marine base"),

                // Obio/Akpor & Greater Port Harcourt
                new("Woji", "Obio/Akpor", "woji,ykc woji,illom woji"),
                new("Elelenwo", "Obio/Akpor", "elelenwo,oil mill"),
                new("Rumuibekwe", "Obio/Akpor", "rumuibekwe,rumuibekwe housing estate"),
                new("Rumuomasi", "Obio/Akpor", "rumuomasi,stadium road ph"),
                new("Rumuola", "Obio/Akpor", "rumuola,rumuogba"),
                new("Rumuokwuta", "Obio/Akpor", "rumuokwuta,rumuigbo"),
                new("Ada George", "Obio/Akpor", "ada george,location road,mgbuoba"),
                new("NTA Road", "Obio/Akpor", "nta road,mgbuoshimini"),
                new("Iwofe", "Obio/Akpor", "iwofe,rumuolumeni,elioparanwo,st johns"),
                new("Rumuokoro", "Obio/Akpor", "rumuokoro,east west road ph"),
                new("Sars Road", "Obio/Akpor", "sars road,rukpokwu,rumuosi"),
                new("Eliozu", "Obio/Akpor", "eliozu,eneka,rumunduru"),
                new("Choba", "Obio/Akpor", "choba,alakahia,ozuoba,uniport axis"),

                // Ikwerre, Eleme, Oyigbo, Okrika, Bonny & Other Rivers Towns
                new("Igwuruta", "Ikwerre", "igwuruta,omagwa,greater port harcourt,airport road ph,isiokpo"),
                new("Onne", "Eleme", "onne,eleme,aleto,akpajo,nchia"),
                new("Oyigbo", "Oyigbo", "oyigbo,obigbo,afam road"),
                new("Okrika", "Okrika", "okrika"),
                new("Bonny Island", "Bonny", "bonny,bonny island,finima"),
                new("Omoku", "Ogba/Egbema/Ndoni", "omoku"),
                new("Ahoada", "Ahoada East", "ahoada"),
                new("Bori", "Khana", "bori,degema,buguma")
            },

            // =================================================================
            // MAJOR FOCUS 4: OYO STATE (OY) — Ibadan, Ogbomosho, Oyo & Iseyin
            // =================================================================
            ["OY"] = new NeighbourhoodSeedEntry[]
            {
                // Ibadan GRAs & Premier Estates
                new("Bodija", "Ibadan North", "bodija,old bodija,new bodija,bodija estate"),
                new("Agodi GRA", "Ibadan North", "agodi,agodi gra,uch axis"),
                new("Jericho GRA", "Ibadan North-West", "jericho,jericho gra,idi ishin,nihort"),
                new("Iyaganku GRA", "Ibadan South-West", "iyaganku,iyaganku gra"),
                new("Onireke GRA", "Ibadan North-West", "onireke,onireke gra"),
                new("Alalubosa GRA", "Ibadan South-West", "alalubosa,alalubosa gra"),
                new("Samonda", "Ibadan North", "samonda,aerodrome gra,sango ibadan"),
                new("Kolapo Ishola GRA", "Akinyele", "kolapo ishola,kolapo ishola gra,general gas"),
                new("Carlton Gate Akobo", "Lagelu", "carlton gate ibadan,carlton gate akobo"),
                new("Oluyole Estate", "Ibadan South-West", "oluyole,oluyole estate,oluyole extension"),

                // Ibadan Residential & Commercial Corridors
                new("Akobo", "Lagelu", "akobo,akobo ojurin,basorun,bashorun,ashi"),
                new("Idi-Ape", "Ibadan North-East", "idi ape,iwo road,monatan,lalupon"),
                new("Agbowo (UI Axis)", "Ibadan North", "agbowo,ui ibadan,ojoo,orogun,ajobiewe"),
                new("Mokola", "Ibadan North", "mokola,adamasingba,dugbe"),
                new("Ring Road Ibadan", "Ibadan South-West", "ring road ibadan,mko abiola way,oke ado,molete"),
                new("Challenge", "Ibadan South-East", "challenge ibadan,felele,new garage"),
                new("Alao Akala Way", "Egbeda", "akobo akala,akala express,elebu,arapaja"),
                new("Apata", "Ido", "apata,ologuneru,eleyele,ido ibadan"),
                new("Moniya", "Akinyele", "moniya,akinyele"),

                // Ogbomosho, Oyo Town, Iseyin & Saki
                new("Under G Ogbomosho", "Ogbomosho North", "under g,adenike,lautech,takie,ogbomosho"),
                new("Owode Oyo", "Oyo East", "owode oyo,kosobo,durbar oyo,oyo town"),
                new("Iseyin", "Iseyin", "iseyin"),
                new("Saki", "Saki West", "saki,eruwa")
            },

            // =================================================================
            // MAJOR FOCUS 5: OGUN STATE (OG) — Lagos Border Corridor, Abeokuta & Ota
            // =================================================================
            ["OG"] = new NeighbourhoodSeedEntry[]
            {
                // Lagos-Ibadan Expressway Corridor (Obafemi Owode / Ifo)
                new("Isheri North (OPIC)", "Obafemi Owode", "isheri north,opic isheri,riverview isheri,compass isheri"),
                new("Arepo", "Obafemi Owode", "arepo,journalists estate,voera estate,citiview arepo"),
                new("Magboro", "Obafemi Owode", "magboro,makogi,gaun magboro"),
                new("Ibafo", "Obafemi Owode", "ibafo,aseese,asese"),
                new("Mowe", "Obafemi Owode", "mowe,ofada,mowe ofada,adesan,bluestone mowe,pakuro"),
                new("Redeemed Camp Axis", "Obafemi Owode", "redeemed camp,rccg camp,lottu,simawa"),
                new("Ojodu Abiodun", "Ifo", "ojodu abiodun,berger ogun,denro,denro ishashi"),
                new("Akute", "Ifo", "akute,alagbole,ajuwon,lambe,matogun,oke aro,agbado"),
                new("Ifo Town", "Ifo", "ifo,ewekoro,papalanto"),

                // Sango-Ota & Agbara Industrial/Residential Corridor
                new("Sango-Ota", "Ado-Odo/Ota", "sango ota,sango-ota,joju,oju ore,ijoko"),
                new("Ota GRA", "Ado-Odo/Ota", "ota gra,canaanland,winners ota,bells ota,obasanjo ota"),
                new("Agbara Estate", "Ado-Odo/Ota", "agbara,agbara estate,opic agbara,igbesa,lusada,atan ota"),

                // Abeokuta (State Capital)
                new("Ibara GRA", "Abeokuta South", "ibara,ibara gra,ibara housing estate,oke ilewo,panseke,onikolobo"),
                new("Oke-Mosan", "Abeokuta South", "oke mosan,laderin,laderin estate,kemta,idi aba,asero"),
                new("Camp Alabata", "Odeda", "camp abeokuta,alabata,funaab,obantoko"),
                new("Adigbe", "Abeokuta North", "adigbe,fajol,lafenwa,kuto,abeokuta"),

                // Sagamu, Remo, Ijebu-Ode & Yewa
                new("Sagamu GRA", "Sagamu", "sagamu,sagamu gra,makun sagamu,sagamu interchange,ogijo"),
                new("Ilisan-Remo", "Ikenne", "ilisan,ilishan remo,babcock,ikenne,iperu"),
                new("Ijebu-Ode GRA", "Ijebu Ode", "ijebu ode,ijebu-ode gra,igbeba,ago iwoye"),
                new("Ilaro", "Egbado South", "ilaro")
            },

            // =================================================================
            // ALL OTHER 32 NIGERIAN STATES — Key GRAs, Estates & Rental Hubs
            // =================================================================
            ["AB"] = new NeighbourhoodSeedEntry[]
            {
                new("Umuahia GRA", "Umuahia North", "umuahia gra,low cost umuahia,uzoakoli road,umuahia"),
                new("Ogbor Hill", "Aba North", "ogbor hill,aba gra,abayi,osusu,ariaria,aba")
            },
            ["AD"] = new NeighbourhoodSeedEntry[]
            {
                new("Jimeta GRA", "Yola North", "jimeta,jimeta gra,karewa,bekaji,doubeli"),
                new("Yola Town", "Yola South", "yola,modibbo adama,mubi")
            },
            ["AK"] = new NeighbourhoodSeedEntry[]
            {
                new("Shelter Afrique Estate", "Uyo", "shelter afrique,shelter afrique uyo"),
                new("Ewet Housing Estate", "Uyo", "ewet housing,osongama,nwaniba road,ikot ekpene road uyo,uyo"),
                new("Eket GRA", "Eket", "eket,eket gra,ikot ekpene,oron")
            },
            ["AN"] = new NeighbourhoodSeedEntry[]
            {
                new("Agu Awka GRA", "Awka South", "agu awka,ngozi estate,udoka housing estate,okpuno,ifite awka,awka"),
                new("Onitsha GRA", "Onitsha North", "onitsha gra,omagba,3-3 onitsha,fegge,awada,onitsha"),
                new("Nnewi", "Nnewi North", "nnewi,umudim,otolo nnewi,ekwueme")
            },
            ["BA"] = new NeighbourhoodSeedEntry[]
            {
                new("Bauchi GRA", "Bauchi", "bauchi gra,new gra bauchi,fadaman mada,yelwa bauchi,wuntin dada,azare")
            },
            ["BY"] = new NeighbourhoodSeedEntry[]
            {
                new("Yenagoa GRA", "Yenagoa", "yenagoa,opa,biogbolo,kpansia yenagoa,azikoro,agudama,ogbia")
            },
            ["BE"] = new NeighbourhoodSeedEntry[]
            {
                new("Makurdi GRA", "Makurdi", "makurdi,old gra makurdi,new gra makurdi,high level makurdi,wurukum,north bank"),
                new("Gboko", "Gboko", "gboko,oturkpo")
            },
            ["BO"] = new NeighbourhoodSeedEntry[]
            {
                new("Old GRA Maiduguri", "Maiduguri", "maiduguri,old gra maiduguri,bolori,pompomari,giwa barracks axis,biu")
            },
            ["CR"] = new NeighbourhoodSeedEntry[]
            {
                new("State Housing Calabar", "Calabar Municipal", "state housing calabar,calabar gra,asari eso,parliamentary extension,marian,8 miles,calabar"),
                new("Calabar South", "Calabar South", "calabar south,ekpo abasi,ikom,ogoja")
            },
            ["DE"] = new NeighbourhoodSeedEntry[]
            {
                new("Asaba GRA", "Oshimili South", "asaba gra,core area asaba,summit road,okpanam,okpanam road,nnebisi road,asaba"),
                new("Effurun GRA", "Uvwie", "effurun,pti road,airport road warri,ekpan,dsc"),
                new("Warri GRA", "Warri South", "warri gra,edjeba,ogunu,warri,sapele,ughelli,agbor")
            },
            ["EB"] = new NeighbourhoodSeedEntry[]
            {
                new("Presco / Mile 50", "Abakaliki", "abakaliki,mile 50,presco,kpirikpiri,azuiyiokwu,afikpo")
            },
            ["ED"] = new NeighbourhoodSeedEntry[]
            {
                new("Benin GRA", "Oredo", "benin gra,airport road benin,adolor,etete,ihama,benin city"),
                new("Ugbowo", "Egor", "ugbowo,ekosodin,bdpa,uselu"),
                new("Sapele Road Benin", "Ikpoba-Okha", "sapele road benin,aduwawa,ikpoba hill,ekenwan road,auchi,ekpoma")
            },
            ["EK"] = new NeighbourhoodSeedEntry[]
            {
                new("Ado-Ekiti GRA", "Ado Ekiti", "ado ekiti,ado-ekiti gra,basiri,adebayo,fajuyi,oworoko,ikere")
            },
            ["EN"] = new NeighbourhoodSeedEntry[]
            {
                new("Independence Layout", "Enugu North", "independence layout,enugu"),
                new("Enugu GRA", "Enugu North", "enugu gra,golf estate enugu,zoo estate"),
                new("New Haven", "Enugu North", "new haven,trans ekulu,thinkers corner,abakpa,achara layout,uwani,emene,nsukka")
            },
            ["GO"] = new NeighbourhoodSeedEntry[]
            {
                new("Federal Low Cost Gombe", "Gombe", "gombe,federal low cost gombe,tumfure,new gra gombe,bcga")
            },
            ["IM"] = new NeighbourhoodSeedEntry[]
            {
                new("New Owerri", "Owerri West", "new owerri,concord axis,world bank owerri,irete,obinze"),
                new("Ikenegbu Layout", "Owerri Municipal", "ikenegbu,aladinma,prefab owerri,works layout,owerri,orlu,okigwe")
            },
            ["JI"] = new NeighbourhoodSeedEntry[]
            {
                new("Dutse GRA", "Dutse", "dutse,dutse gra,takur,kiyawa road,hadejia")
            },
            ["KD"] = new NeighbourhoodSeedEntry[]
            {
                new("Barnawa", "Kaduna South", "barnawa,narayi,sabon tasha,gonin gora"),
                new("Ungwan Rimi GRA", "Kaduna North", "ungwan rimi,malali,kaduna gra,kawo,millennium city kaduna,kaduna"),
                new("Samaru Zaria", "Sabon Gari", "zaria,samaru,pz zaria,hanwa gra")
            },
            ["KN"] = new NeighbourhoodSeedEntry[]
            {
                new("Nassarawa GRA Kano", "Nasarawa", "nassarawa gra,bompai,hotoro,tarauni,badawa"),
                new("Zoo Road Kano", "Tarauni", "zoo road kano,gyadi gyadi,sharada,rijiiyar zaki,sabon gari kano,kano")
            },
            ["KT"] = new NeighbourhoodSeedEntry[]
            {
                new("Katsina GRA", "Katsina", "katsina gra,goruba,kofar kaura,barhim estate,funtua,daura")
            },
            ["KB"] = new NeighbourhoodSeedEntry[]
            {
                new("Gesse Phase 1 & 2", "Birnin Kebbi", "birnin kebbi,gesse,badariya,bayan kara,argungu")
            },
            ["KO"] = new NeighbourhoodSeedEntry[]
            {
                new("Ganaja / Lokoja GRA", "Lokoja", "lokoja,lokoja gra,ganaja,felele lokoja,phase 2 lokoja,adankolo,anyigba,okene")
            },
            ["KW"] = new NeighbourhoodSeedEntry[]
            {
                new("Ilorin GRA", "Ilorin South", "ilorin gra,fate,tanke,kulende,basin"),
                new("Adewole Estate", "Ilorin West", "adewole estate,taiwo road,gaa akanbi,asadam,ilorin,offa")
            },
            ["NA"] = new NeighbourhoodSeedEntry[]
            {
                new("Mararaba / Ado Karu", "Karu", "mararaba,new karu,ado nasarawa,one man village,masaka,autabalefi"),
                new("Lafia GRA", "Lafia", "lafia,lafia gra,keffi,akwanga")
            },
            ["NI"] = new NeighbourhoodSeedEntry[]
            {
                new("Tunga / Minna GRA", "Chanchaga", "minna,tunga,bosso,kpakungu,chanchaga,maikunkele"),
                new("Suleja", "Suleja", "suleja,madalla,gauraka,bida,kontagora")
            },
            ["ON"] = new NeighbourhoodSeedEntry[]
            {
                new("Alagbaka GRA", "Akure South", "alagbaka,alagbaka gra,ijapo estate,oba ile,futa south gate,oda road,akure,ondo,owo")
            },
            ["OS"] = new NeighbourhoodSeedEntry[]
            {
                new("Osogbo GRA", "Osogbo", "osogbo,osogbo gra,ogo oluwa,alekuwodo,oke fia,dada estate"),
                new("Ile-Ife / Ede", "Ife Central", "ile ife,mayfair ife,parakin,ede,ilesa")
            },
            ["PL"] = new NeighbourhoodSeedEntry[]
            {
                new("Rayfield", "Jos South", "rayfield,jos gra,lamingo,bukuru,dadinkowa,little rayfield,jos")
            },
            ["SO"] = new NeighbourhoodSeedEntry[]
            {
                new("Gawon Nama / Sokoto GRA", "Sokoto North", "sokoto,gawon nama,runjin sambo,sama road,arkilla,bofarawa")
            },
            ["TA"] = new NeighbourhoodSeedEntry[]
            {
                new("Jalingo GRA", "Jalingo", "jalingo,magami,nyamusala,mile six jalingo,wukari")
            },
            ["YO"] = new NeighbourhoodSeedEntry[]
            {
                new("Damaturu GRA", "Damaturu", "damaturu,maisandari,nyanya damaturu,potiskum")
            },
            ["ZA"] = new NeighbourhoodSeedEntry[]
            {
                new("Gusau GRA", "Gusau", "gusau,damba,tudun wada gusau,premier road gusau")
            }
        };
}
