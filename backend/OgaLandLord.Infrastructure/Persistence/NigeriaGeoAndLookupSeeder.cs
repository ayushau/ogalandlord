using Microsoft.EntityFrameworkCore;
using OgaLandLord.Application.Common;
using OgaLandLord.Domain.Modules.Lookups;

namespace OgaLandLord.Infrastructure.Persistence;

public static class NigeriaGeoAndLookupSeeder
{
    public static async Task EnsureSeededAsync(IAppDbContext db, CancellationToken ct = default)
    {
        bool changed = false;

        if (!await db.NigeriaStates.AnyAsync(ct))
        {
            var statesData = GetAllStatesWithMappedLgas();
            int stateSort = 1;
            foreach (var s in statesData)
            {
                var stateEntity = new NigeriaState
                {
                    Code = s.Code,
                    Name = s.Name,
                    CapitalCity = s.Capital,
                    GeopoliticalZone = s.Zone,
                    SortOrder = stateSort++,
                    IsActive = true
                };
                db.NigeriaStates.Add(stateEntity);

                int lgaSort = 1;
                foreach (var lgaName in s.Lgas.OrderBy(x => x, StringComparer.OrdinalIgnoreCase))
                {
                    db.NigeriaLgas.Add(new NigeriaLga
                    {
                        StateId = stateEntity.Id,
                        StateCode = stateEntity.Code,
                        StateName = stateEntity.Name,
                        Name = lgaName,
                        SortOrder = lgaSort++,
                        IsActive = true
                    });
                }
            }
            changed = true;
        }

        if (!await db.NigeriaNeighbourhoods.AnyAsync(ct))
        {
            if (changed)
            {
                await db.SaveChangesAsync(ct);
                changed = false;
            }

            int seededNeighbourhoods = await NigeriaNeighbourhoodCatalog.SeedMissingDefaultsAsync(db, null, ct);
            if (seededNeighbourhoods > 0)
            {
                changed = true;
            }
        }

        var existingLookupKeys = (await db.LookupItems.AsNoTracking()
            .Select(i => i.Category + "::" + i.Code)
            .ToListAsync(ct))
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        var defaults = GetDefaultLookupItems();
        var missingLookups = defaults
            .Where(d => !existingLookupKeys.Contains($"{d.Category}::{d.Code}"))
            .ToList();

        if (missingLookups.Count > 0)
        {
            db.LookupItems.AddRange(missingLookups);
            changed = true;
        }

        if (!await db.PlatformRuntimeSettings.AnyAsync(ct))
        {
            db.PlatformRuntimeSettings.Add(new PlatformRuntimeSettings
            {
                EnvironmentMode = "Development",
                ActivePaymentProvider = "Paystack",
                PaymentCallbackUrl = "http://127.0.0.1:5173/payment-callback"
            });
            changed = true;
        }

        if (changed)
        {
            await db.SaveChangesAsync(ct);
        }
    }

    private sealed record StateSeedSpec(string Code, string Name, string Capital, string Zone, string[] Lgas);

    private static List<StateSeedSpec> GetAllStatesWithMappedLgas() => new()
    {
        new("AB", "Abia", "Umuahia", "South-East", new[]
        {
            "Aba North", "Aba South", "Arochukwu", "Bende", "Ikwuano", "Isiala Ngwa North",
            "Isiala Ngwa South", "Isuikwuato", "Obi Ngwa", "Ohafia", "Osisioma Ngwa",
            "Ugwunagbo", "Ukwa East", "Ukwa West", "Umuahia North", "Umuahia South", "Umu Nneochi"
        }),
        new("AD", "Adamawa", "Yola", "North-East", new[]
        {
            "Demsa", "Fufore", "Ganye", "Gayuk", "Gombi", "Grie", "Hong", "Jada", "Lamurde",
            "Madagali", "Maiha", "Mayo-Belwa", "Michika", "Mubi North", "Mubi South",
            "Numan", "Shelleng", "Song", "Toungo", "Yola North", "Yola South"
        }),
        new("AK", "Akwa Ibom", "Uyo", "South-South", new[]
        {
            "Abak", "Eastern Obolo", "Eket", "Esit Eket", "Essien Udim", "Etim Ekpo", "Etinan",
            "Ibeno", "Ibesikpo Asutan", "Ibiono-Ibom", "Ika", "Ikono", "Ikot Abasi", "Ikot Ekpene",
            "Ini", "Itu", "Mbo", "Mkpat-Enin", "Nsit-Atai", "Nsit-Ibom", "Nsit-Ubium", "Obot Akara",
            "Okobo", "Onna", "Oron", "Oruk Anam", "Udung-Uko", "Ukanafun", "Uruan",
            "Urue-Offong/Oruko", "Uyo"
        }),
        new("AN", "Anambra", "Awka", "South-East", new[]
        {
            "Aguata", "Anambra East", "Anambra West", "Anaocha", "Awka North", "Awka South",
            "Ayamelum", "Dunukofia", "Ekwusigo", "Idemili North", "Idemili South", "Ihiala",
            "Njikoka", "Nnewi North", "Nnewi South", "Ogbaru", "Onitsha North", "Onitsha South",
            "Orumba North", "Orumba South", "Oyi"
        }),
        new("BA", "Bauchi", "Bauchi", "North-East", new[]
        {
            "Alkaleri", "Bauchi", "Bogoro", "Damban", "Darazo", "Dass", "Gamawa", "Ganjuwa",
            "Giade", "Itas/Gadau", "Jama'are", "Katagum", "Kirfi", "Misau", "Ningi", "Shira",
            "Tafawa Balewa", "Toro", "Warji", "Zaki"
        }),
        new("BY", "Bayelsa", "Yenagoa", "South-South", new[]
        {
            "Brass", "Ekeremor", "Kolokuma/Opokuma", "Nembe", "Ogbia", "Sagbama",
            "Southern Ijaw", "Yenagoa"
        }),
        new("BE", "Benue", "Makurdi", "North-Central", new[]
        {
            "Ado", "Agatu", "Apa", "Buruku", "Gboko", "Guma", "Gwer East", "Gwer West",
            "Katsina-Ala", "Konshisha", "Kwande", "Logo", "Makurdi", "Obi", "Ogbadibo",
            "Ohimini", "Oju", "Okpokwu", "Oturkpo", "Tarka", "Ukum", "Ushongo", "Vandeikya"
        }),
        new("BO", "Borno", "Maiduguri", "North-East", new[]
        {
            "Abadam", "Askira/Uba", "Bama", "Bayo", "Biu", "Chibok", "Damboa", "Dikwa",
            "Gubio", "Guzamala", "Gwoza", "Hawul", "Jere", "Kaga", "Kala/Balge", "Konduga",
            "Kukawa", "Kwaya Kusar", "Mafa", "Magumeri", "Maiduguri", "Marte", "Mobbar",
            "Monguno", "Ngala", "Nganzai", "Shani"
        }),
        new("CR", "Cross River", "Calabar", "South-South", new[]
        {
            "Abi", "Akamkpa", "Akpabuyo", "Bakassi", "Bekwarra", "Biase", "Boki",
            "Calabar Municipal", "Calabar South", "Etung", "Ikom", "Obanliku", "Obubra",
            "Obudu", "Odukpani", "Ogoja", "Yakurr", "Yala"
        }),
        new("DE", "Delta", "Asaba", "South-South", new[]
        {
            "Aniocha North", "Aniocha South", "Bomadi", "Burutu", "Ethiope East", "Ethiope West",
            "Ika North East", "Ika South", "Isoko North", "Isoko South", "Ndokwa East",
            "Ndokwa West", "Okpe", "Oshimili North", "Oshimili South", "Patani", "Sapele",
            "Udu", "Ughelli North", "Ughelli South", "Ukwuani", "Uvwie", "Warri North",
            "Warri South", "Warri South West"
        }),
        new("EB", "Ebonyi", "Abakaliki", "South-East", new[]
        {
            "Abakaliki", "Afikpo North", "Afikpo South", "Ebonyi", "Ezza North", "Ezza South",
            "Ikwo", "Ishielu", "Ivo", "Izzi", "Ohaozara", "Ohaukwu", "Onicha"
        }),
        new("ED", "Edo", "Benin City", "South-South", new[]
        {
            "Akoko-Edo", "Egor", "Esan Central", "Esan North-East", "Esan South-East",
            "Esan West", "Etsako Central", "Etsako East", "Etsako West", "Igueben",
            "Ikpoba-Okha", "Oredo", "Orhionmwon", "Ovia North-East", "Ovia South-West",
            "Owan East", "Owan West", "Uhunmwonde"
        }),
        new("EK", "Ekiti", "Ado Ekiti", "South-West", new[]
        {
            "Ado Ekiti", "Efon", "Ekiti East", "Ekiti South-West", "Ekiti West", "Emure",
            "Gbonyin", "Ido Osi", "Ijero", "Ikere", "Ikole", "Ilejemeje",
            "Irepodun/Ifelodun", "Ise/Orun", "Moba", "Oye"
        }),
        new("EN", "Enugu", "Enugu", "South-East", new[]
        {
            "Aninri", "Awgu", "Enugu East", "Enugu North", "Enugu South", "Ezeagu",
            "Igbo Etiti", "Igbo Eze North", "Igbo Eze South", "Isi Uzo", "Nkanu East",
            "Nkanu West", "Nsukka", "Oji River", "Udenu", "Udi", "Uzo-Uwani"
        }),
        new("FC", "FCT", "Abuja", "North-Central", new[]
        {
            "Abaji", "Abuja Municipal (AMAC)", "Bwari", "Gwagwalada", "Kuje", "Kwali"
        }),
        new("GO", "Gombe", "Gombe", "North-East", new[]
        {
            "Akko", "Balanga", "Billiri", "Dukku", "Funakaye", "Gombe", "Kaltungo",
            "Kwami", "Nafada", "Shongom", "Yamaltu/Deba"
        }),
        new("IM", "Imo", "Owerri", "South-East", new[]
        {
            "Aboh Mbaise", "Ahiazu Mbaise", "Ehime Mbano", "Ezinihitte Mbaise", "Ideato North",
            "Ideato South", "Ihitte/Uboma", "Ikeduru", "Isiala Mbano", "Isu", "Mbaitoli",
            "Ngor Okpala", "Njaba", "Nkwerre", "Nwangele", "Obowo", "Oguta", "Ohaji/Egbema",
            "Okigwe", "Orlu", "Orsu", "Oru East", "Oru West", "Owerri Municipal",
            "Owerri North", "Owerri West", "Unuimo"
        }),
        new("JI", "Jigawa", "Dutse", "North-West", new[]
        {
            "Auyo", "Babura", "Biriniwa", "Birnin Kudu", "Buji", "Dutse", "Gagarawa",
            "Garki", "Gumel", "Guri", "Gwaram", "Gwiwa", "Hadejia", "Jahun", "Kafin Hausa",
            "Kaugama", "Kazaure", "Kiri Kasama", "Kiyawa", "Maigatari", "Malam Madori",
            "Miga", "Ringim", "Roni", "Sule Tankarkar", "Taura", "Yankwashi"
        }),
        new("KD", "Kaduna", "Kaduna", "North-West", new[]
        {
            "Birnin Gwari", "Chikun", "Giwa", "Igabi", "Ikara", "Jaba", "Jema'a", "Kachia",
            "Kaduna North", "Kaduna South", "Kagarko", "Kajuru", "Kaura", "Kauru", "Kubau",
            "Kudan", "Lere", "Makarfi", "Sabon Gari", "Sanga", "Soba", "Zangon Kataf", "Zaria"
        }),
        new("KN", "Kano", "Kano", "North-West", new[]
        {
            "Ajingi", "Albasu", "Bagwai", "Bebeji", "Bichi", "Bunkure", "Dala", "Dambatta",
            "Dawakin Kudu", "Dawakin Tofa", "Doguwa", "Fagge", "Gabasawa", "Garko",
            "Garun Mallam", "Gaya", "Gezawa", "Gwale", "Gwarzo", "Kabo", "Kano Municipal",
            "Karaye", "Kibiya", "Kiru", "Kumbotso", "Kunchi", "Kura", "Madobi", "Makoda",
            "Minjibir", "Nasarawa", "Rano", "Rimin Gado", "Rogo", "Shanono", "Sumaila",
            "Takai", "Tarauni", "Tofa", "Tsanyawa", "Tudun Wada", "Ungogo", "Warawa", "Wudil"
        }),
        new("KT", "Katsina", "Katsina", "North-West", new[]
        {
            "Bakori", "Batagarawa", "Batsari", "Baure", "Bindawa", "Charanchi", "Dandume",
            "Danja", "Dan Musa", "Daura", "Dutsi", "Dutsin-Ma", "Faskari", "Funtua",
            "Ingawa", "Jibia", "Kafur", "Kaita", "Kankara", "Kankia", "Katsina", "Kurfi",
            "Kusada", "Mai'Adua", "Malumfashi", "Mani", "Mashi", "Matazu", "Musawa",
            "Rimi", "Sabuwa", "Safana", "Sandamu", "Zango"
        }),
        new("KB", "Kebbi", "Birnin Kebbi", "North-West", new[]
        {
            "Aleiro", "Arewa Dandi", "Argungu", "Augie", "Bagudo", "Birnin Kebbi", "Bunza",
            "Dandi", "Fakai", "Gwandu", "Jega", "Kalgo", "Koko/Besse", "Maiyama", "Ngaski",
            "Sakaba", "Shanga", "Suru", "Wasagu/Danko", "Yauri", "Zuru"
        }),
        new("KO", "Kogi", "Lokoja", "North-Central", new[]
        {
            "Adavi", "Ajaokuta", "Ankpa", "Bassa", "Dekina", "Ibaji", "Idah",
            "Igalamela-Odolu", "Ijumu", "Kabba/Bunu", "Kogi", "Lokoja", "Mopa-Muro", "Ofu",
            "Ogori/Magongo", "Okehi", "Okene", "Olamaboro", "Omala", "Yagba East", "Yagba West"
        }),
        new("KW", "Kwara", "Ilorin", "North-Central", new[]
        {
            "Asa", "Baruten", "Edu", "Ekiti", "Ifelodun", "Ilorin East", "Ilorin South",
            "Ilorin West", "Irepodun", "Isin", "Kaiama", "Moro", "Offa", "Oke Ero",
            "Oyun", "Pategi"
        }),
        new("LA", "Lagos", "Ikeja", "South-West", new[]
        {
            "Agege", "Ajeromi-Ifelodun", "Alimosho", "Amuwo-Odofin", "Apapa", "Badagry",
            "Epe", "Eti-Osa", "Ibeju-Lekki", "Ifako-Ijaiye", "Ikeja", "Ikorodu", "Kosofe",
            "Lagos Island", "Lagos Mainland", "Mushin", "Ojo", "Oshodi-Isolo", "Shomolu", "Surulere"
        }),
        new("NA", "Nasarawa", "Lafia", "North-Central", new[]
        {
            "Akwanga", "Awe", "Doma", "Karu", "Keana", "Keffi", "Kokona", "Lafia",
            "Nasarawa", "Nasarawa Egon", "Obi", "Toto", "Wamba"
        }),
        new("NI", "Niger", "Minna", "North-Central", new[]
        {
            "Agaie", "Agwara", "Bida", "Borgu", "Bosso", "Chanchaga", "Edati", "Gbako",
            "Gurara", "Katcha", "Kontagora", "Lapai", "Lavun", "Magama", "Mariga",
            "Mashegu", "Mokwa", "Munya", "Paikoro", "Rafi", "Rijau", "Shiroro",
            "Suleja", "Tafa", "Wushishi"
        }),
        new("OG", "Ogun", "Abeokuta", "South-West", new[]
        {
            "Abeokuta North", "Abeokuta South", "Ado-Odo/Ota", "Egbado North", "Egbado South",
            "Ewekoro", "Ifo", "Ijebu East", "Ijebu North", "Ijebu North East", "Ijebu Ode",
            "Ikenne", "Imeko Afon", "Ipokia", "Obafemi Owode", "Odeda", "Odogbolu",
            "Ogun Waterside", "Remo North", "Sagamu"
        }),
        new("ON", "Ondo", "Akure", "South-West", new[]
        {
            "Akoko North-East", "Akoko North-West", "Akoko South-East", "Akoko South-West",
            "Akure North", "Akure South", "Ese Odo", "Idanre", "Ifedore", "Ilaje",
            "Ile Oluji/Okeigbo", "Irele", "Odigbo", "Okitipupa", "Ondo East", "Ondo West",
            "Ose", "Owo"
        }),
        new("OS", "Osun", "Osogbo", "South-West", new[]
        {
            "Aiyedaade", "Aiyedire", "Atakunmosa East", "Atakunmosa West", "Boluwaduro",
            "Boripe", "Ede North", "Ede South", "Egbedore", "Ejigbo", "Ife Central",
            "Ife East", "Ife North", "Ife South", "Ifedayo", "Ifelodun", "Ila",
            "Ilesa East", "Ilesa West", "Irepodun", "Irewole", "Isokan", "Iwo", "Obokun",
            "Odo Otin", "Ola Oluwa", "Olorunda", "Oriade", "Orolu", "Osogbo"
        }),
        new("OY", "Oyo", "Ibadan", "South-West", new[]
        {
            "Afijio", "Akinyele", "Atiba", "Atisbo", "Egbeda", "Ibadan North",
            "Ibadan North-East", "Ibadan North-West", "Ibadan South-East", "Ibadan South-West",
            "Ibarapa Central", "Ibarapa East", "Ibarapa North", "Ido", "Irepo", "Iseyin",
            "Itesiwaju", "Iwajowa", "Kajola", "Lagelu", "Ogbomosho North", "Ogbomosho South",
            "Ogo Oluwa", "Olorunsogo", "Oluyole", "Ona Ara", "Orelope", "Ori Ire",
            "Oyo East", "Oyo West", "Saki East", "Saki West", "Surulere"
        }),
        new("PL", "Plateau", "Jos", "North-Central", new[]
        {
            "Barkin Ladi", "Bassa", "Bokkos", "Jos East", "Jos North", "Jos South", "Kanam",
            "Kanke", "Langtang North", "Langtang South", "Mangu", "Mikang", "Pankshin",
            "Qua'an Pan", "Riyom", "Shendam", "Wase"
        }),
        new("RV", "Rivers", "Port Harcourt", "South-South", new[]
        {
            "Abua/Odual", "Ahoada East", "Ahoada West", "Akuku-Toru", "Andoni", "Asari-Toru",
            "Bonny", "Degema", "Eleme", "Emohua", "Etche", "Gokana", "Ikwerre", "Khana",
            "Obio/Akpor", "Ogba/Egbema/Ndoni", "Ogu/Bolo", "Okrika", "Omuma", "Opobo/Nkoro",
            "Oyigbo", "Port Harcourt", "Tai"
        }),
        new("SO", "Sokoto", "Sokoto", "North-West", new[]
        {
            "Binji", "Bodinga", "Dange Shuni", "Gada", "Goronyo", "Gudu", "Gwadabawa",
            "Illela", "Isa", "Kebbe", "Kware", "Rabah", "Sabon Birni", "Shagari", "Silame",
            "Sokoto North", "Sokoto South", "Tambuwal", "Tangaza", "Tureta", "Wamako",
            "Wurno", "Yabo"
        }),
        new("TA", "Taraba", "Jalingo", "North-East", new[]
        {
            "Ardo Kola", "Bali", "Donga", "Gashaka", "Gassol", "Ibi", "Jalingo",
            "Karim Lamido", "Kurmi", "Lau", "Sardauna", "Takum", "Ussa", "Wukari",
            "Yorro", "Zing"
        }),
        new("YO", "Yobe", "Damaturu", "North-East", new[]
        {
            "Bade", "Bursari", "Damaturu", "Fika", "Fune", "Geidam", "Gujba", "Gulani",
            "Jakusko", "Karasuwa", "Machina", "Nangere", "Nguru", "Potiskum", "Tarmuwa",
            "Yunusari", "Yusufari"
        }),
        new("ZA", "Zamfara", "Gusau", "North-West", new[]
        {
            "Anka", "Bakura", "Birnin Magaji/Kiyaw", "Bukkuyum", "Bungudu", "Chafe",
            "Gummi", "Gusau", "Kaura Namoda", "Maradun", "Maru", "Shinkafi",
            "Talata Mafara", "Zurmi"
        })
    };

    private static List<LookupItem> GetDefaultLookupItems()
    {
        var items = new List<LookupItem>();

        void AddGroup(string category, (string Code, string Label, string? EnumVal, string? Desc)[] entries)
        {
            int sort = 1;
            foreach (var e in entries)
            {
                items.Add(new LookupItem
                {
                    Category = category,
                    Code = e.Code,
                    Label = e.Label,
                    SystemEnumValue = e.EnumVal,
                    Description = e.Desc,
                    SortOrder = sort++,
                    IsSystemSeeded = true,
                    IsActive = true
                });
            }
        }

        AddGroup("PropertyType", new (string, string, string?, string?)[]
        {
            ("FlatApartment", "Block of Flats / Apartments", "FlatApartment", "Multi-unit residential block or standard apartment"),
            ("StudioSelfContain", "Studio / Self-Contain", "StudioSelfContain", "Single-room en-suite residential studio"),
            ("Duplex", "Duplex / Terrace Estate", "Duplex", "Terraced or duplex residential home"),
            ("DetachedHouse", "Detached House", "DetachedHouse", "Standalone single-family residential house"),
            ("SemiDetachedHouse", "Semi-Detached House", "SemiDetachedHouse", "Twin or semi-detached residential home"),
            ("Bungalow", "Bungalow", "Bungalow", "Single-storey residential bungalow"),
            ("ServicedApartment", "Serviced Apartment", "ServicedApartment", "Managed apartment with facility & power services"),
            ("Mansion", "Luxury Mansion / Villa", "Mansion", "High-end large-compound residence"),
            ("Office", "Office Suite / Workspace", "Office", "Commercial office space"),
            ("Shop", "Retail Shop / Showroom", "Shop", "Ground-floor or plaza retail unit"),
            ("Warehouse", "Warehouse / Industrial Bay", "Warehouse", "Storage or logistics facility"),
            ("CommercialPremises", "Commercial Complex / Plaza", "CommercialPremises", "Multi-tenant commercial building"),
            ("Other", "Other Property Type", "Other", "Specialised or mixed-use property")
        });

        AddGroup("PropertyCondition", new (string, string, string?, string?)[]
        {
            ("NewlyBuilt", "Newly Built", "NewlyBuilt", "Brand-new construction with modern finishes"),
            ("LuxuryServiced", "Luxury Serviced", "LuxuryServiced", "Premium grade with full estate & power management"),
            ("Renovated", "Recently Renovated", "Renovated", "Refurbished interior, plumbing, and fittings"),
            ("Good", "Good / Well Maintained", "Good", "Clean, move-in-ready condition"),
            ("Fair", "Fair / Standard Condition", "Fair", "Functional older building with standard finishes"),
            ("NeedsWork", "Needs Minor Upgrade", "NeedsWork", "Requires cosmetic painting or minor repairs")
        });

        AddGroup("FurnishingType", new (string, string, string?, string?)[]
        {
            ("Unfurnished", "Unfurnished", "Unfurnished", "Standard vacant shell with fixed sanitary & kitchen fittings"),
            ("SemiFurnished", "Semi-Furnished", "SemiFurnished", "Includes fitted kitchen appliances, wardrobes, or ACs"),
            ("FullyFurnished", "Fully Furnished", "FullyFurnished", "Move-in ready with living, bedroom, and kitchen furniture"),
            ("Serviced", "Furnished & Serviced", "Serviced", "Fully furnished with managed power, cleaning, and security")
        });

        AddGroup("PropertySubtype", new (string, string, string?, string?)[]
        {
            ("StandardFlat", "Standard Flat / Apartment", null, "2, 3, or 4-bedroom residential flat"),
            ("MiniFlat", "Mini Flat (Room & Parlour)", null, "1-bedroom living room + bedroom apartment"),
            ("SelfContain", "Room Self-Contain", null, "Studio room with private bathroom & kitchenette"),
            ("Penthouse", "Penthouse Apartment", null, "Top-floor executive residence"),
            ("Maisonette", "Maisonette", null, "Split-level apartment within a residential block"),
            ("TerracedDuplex", "Terraced Duplex", null, "Row duplex in a gated estate"),
            ("SemiDetachedDuplex", "Semi-Detached Duplex", null, "Twin duplex sharing one party wall"),
            ("FullyDetachedDuplex", "Fully Detached Duplex", null, "Standalone duplex with private compound")
        });

        AddGroup("BillCategory", new (string, string, string?, string?)[]
        {
            ("Water", "Water Supply & Treatment", null, "Borehole & water treatment plant levy"),
            ("Security", "Estate Security", null, "24/7 uniformed estate or street security levy"),
            ("Waste", "Waste Disposal (LAWMA / AEPB)", null, "Municipal & estate refuse collection"),
            ("Power", "Power / Generator & Diesel", null, "Shared estate power or diesel contribution"),
            ("Cleaning", "Common Area Cleaning", null, "Stairwell, compound, and horticulture upkeep"),
            ("Internet", "Fibre Internet", null, "Shared estate fibre broadband"),
            ("Sewage", "Sewage & Evacuation", null, "Septic or central sewage maintenance"),
            ("General", "General Facility Levy", null, "Other recurring apartment or estate utility")
        });

        AddGroup("ChargeType", new (string, string, string?, string?)[]
        {
            ("LegalAgreement", "Legal & Tenancy Agreement Fee", null, "Documentation & legal preparation charge"),
            ("CautionDeposit", "Caution / Security & Damages Deposit", null, "Refundable exit inspection deposit"),
            ("ServiceCharge", "Annual Base Service Charge", null, "Annual estate facility & maintenance charge"),
            ("AgencyAdmin", "Agency / Administrative Fee", null, "Management onboarding charge"),
            ("DevelopmentLevy", "Estate Infrastructure / Gate Pass", null, "Estate access card or resident sticker fee"),
            ("MeterCard", "Prepaid Meter Onboarding", null, "Smart sub-meter activation fee")
        });

        AddGroup("MaintenanceCategory", new (string, string, string?, string?)[]
        {
            ("Plumbing", "Plumbing & Water Supply", null, "Pipes, taps, water heaters, borehole pumps, leaks"),
            ("Electrical", "Electrical & Power", null, "Wiring, distribution board, sockets, prepaid meter, inverter"),
            ("RoofingCeiling", "Roofing & POP Ceiling", null, "Roof leakage, ceiling boards, gutters"),
            ("CarpentryDoors", "Doors, Windows & Locks", null, "Security doors, aluminium windows, wardrobes, cabinetry"),
            ("AirConditioning", "Air Conditioning & Ventilation", null, "Split AC servicing, gas refill, drainage"),
            ("PaintingMasonry", "Painting, Tiles & Masonry", null, "Wall dampness, cracked tiles, plastering"),
            ("Appliances", "Fitted Kitchen & Appliances", null, "Extractor hood, gas hob, oven, water dispenser"),
            ("GeneralCompound", "Compound, Gate & Drainage", null, "Interlocking stones, gate motor, perimeter fence")
        });

        AddGroup("Amenity", new (string, string, string?, string?)[]
        {
            ("BoreholeWater", "Treated Borehole Water", null, "Clean treated water supply"),
            ("Security24Hr", "24/7 Gated Security", null, "Controlled estate access & security personnel"),
            ("StandbyGenerator", "Standby Generator / Solar Inverter", null, "Backup power system"),
            ("PrepaidMeter", "Dedicated Prepaid Meter", null, "Individual apartment electricity metering"),
            ("FittedKitchen", "Fitted Kitchen", null, "Cabinets, heat extractor, and cooker"),
            ("BoysQuarters", "Boys Quarters (BQ)", null, "Attached domestic staff room"),
            ("SwimmingPool", "Swimming Pool", null, "Resident recreational pool"),
            ("Gym", "Fitness Gym", null, "On-site resident gym"),
            ("Elevator", "Passenger Elevator", null, "Lift access for multi-storey blocks"),
            ("Cctv", "CCTV Surveillance", null, "Common area camera monitoring"),
            ("FibreInternet", "Fibre-to-the-Home Ready", null, "High-speed broadband ducting")
        });

        // DB-driven House-Hunting NL Parser Neighbourhood & Area Tokens (SystemEnumValue = "State|CityOrLga", Description = match aliases)
        AddGroup("HouseHuntingArea", new (string, string, string?, string?)[]
        {
            ("RoyalPineEstate", "Royal Pine Estate", "Lagos|Eti-Osa", "royal pine estate,royal pine estates,royal pine"),
            ("OrchidLekki", "Orchid", "Lagos|Eti-Osa", "orchid road,orchid lekki,orchid"),
            ("LekkiPhase1", "Lekki Phase 1", "Lagos|Eti-Osa", "lekki phase 1,lekki phase i,phase 1 lekki"),
            ("IkateLekki", "Ikate", "Lagos|Eti-Osa", "ikate elegushi,ikate"),
            ("ChevronLekki", "Chevron", "Lagos|Eti-Osa", "chevron drive,chevron toll,chevron"),
            ("OsapaLekki", "Osapa London", "Lagos|Eti-Osa", "osapa london,osapa"),
            ("Lekki", "Lekki", "Lagos|Eti-Osa", "lekki"),
            ("Ikoyi", "Ikoyi", "Lagos|Eti-Osa", "old ikoyi,banana island,parkview,ikoyi"),
            ("VictoriaIsland", "Victoria Island", "Lagos|Eti-Osa", "victoria island,oniru"),
            ("Ajah", "Ajah", "Lagos|Eti-Osa", "ajah,abraham adesanya,badore"),
            ("Sangotedo", "Sangotedo", "Lagos|Ibeju-Lekki", "sangotedo"),
            ("IkejaGra", "Ikeja GRA", "Lagos|Ikeja", "ikeja gra"),
            ("Ikeja", "Ikeja", "Lagos|Ikeja", "ikeja,opebi,allen,alausa"),
            ("Yaba", "Yaba", "Lagos|Lagos Mainland", "yaba,akoka,alagomeji,sabo"),
            ("Surulere", "Surulere", "Lagos|Surulere", "surulere,bode thomas,adeniran ogunsanya"),
            ("Gbagada", "Gbagada", "Lagos|Kosofe", "gbagada"),
            ("Magodo", "Magodo", "Lagos|Kosofe", "magodo"),
            ("Maitama", "Maitama", "FCT|Abuja Municipal", "maitama"),
            ("Wuse2", "Wuse 2", "FCT|Abuja Municipal", "wuse 2,wuse ii,wuse,abuja"),
            ("Asokoro", "Asokoro", "FCT|Abuja Municipal", "asokoro"),
            ("Jabi", "Jabi", "FCT|Abuja Municipal", "jabi"),
            ("Gwarinpa", "Gwarinpa", "FCT|Bwari", "gwarinpa"),
            ("Lugbe", "Lugbe", "FCT|Abuja Municipal", "lugbe"),
            ("NewGraPh", "New GRA", "Rivers|Port Harcourt", "new gra,port harcourt"),
            ("PeterOdiliPh", "Peter Odili Road", "Rivers|Port Harcourt", "peter odili road,peter odili"),
            ("Bodija", "Bodija", "Oyo|Ibadan North", "bodija,ibadan"),
            ("IndependenceLayout", "Independence Layout", "Enugu|Enugu North", "independence layout,enugu")
        });

        // DB-driven House-Hunting NL Property Type Keyword Tokens (ordered specific -> general)
        AddGroup("HouseHuntingPropertyToken", new (string, string, string?, string?)[]
        {
            ("SemiDetachedHouse", "Semi-Detached House", "SemiDetachedHouse", "semi-detached,semi detached"),
            ("Duplex", "Duplex", "Duplex", "duplex,duplexes,terrace,terraced,maisonette,triplex"),
            ("DetachedHouse", "Detached House", "DetachedHouse", "detached"),
            ("Bungalow", "Bungalow", "Bungalow", "bungalow,bungalows"),
            ("ServicedApartment", "Serviced Apartment", "ServicedApartment", "serviced apartment,serviced flat,serviced"),
            ("StudioSelfContain", "Studio / Self-Contain", "StudioSelfContain", "self contain,self-contain,studio"),
            ("Office", "Office", "Office", "office"),
            ("Shop", "Shop", "Shop", "shop"),
            ("Warehouse", "Warehouse", "Warehouse", "warehouse"),
            ("CommercialPremises", "Commercial Premises", "CommercialPremises", "commercial,plaza"),
            ("FlatApartment", "Flat / Apartment", "FlatApartment", "flat,flats,apartment,apartments,mini flat,miniflat,penthouse")
        });

        // DB-driven House-Hunting NL Property Subtype Keyword Tokens
        AddGroup("HouseHuntingSubtypeToken", new (string, string, string?, string?)[]
        {
            ("MiniFlat", "Mini Flat (Room & Parlour)", "MiniFlat", "mini flat,miniflat,room and parlour"),
            ("SelfContain", "Self Contain (Studio)", "SelfContain", "self contain,self-contain,studio"),
            ("TerracedDuplex", "Terraced Duplex", "TerracedDuplex", "terrace,terraced"),
            ("SemiDetachedDuplex", "Semi-Detached Duplex", "SemiDetachedDuplex", "semi-detached,semi detached"),
            ("DetachedDuplex", "Detached Duplex", "DetachedDuplex", "detached duplex,fully detached"),
            ("PenthouseApartment", "Penthouse Apartment", "PenthouseApartment", "penthouse"),
            ("Maisonette", "Maisonette", "Maisonette", "maisonette"),
            ("OfficeSpace", "Office Space", "OfficeSpace", "office"),
            ("RetailShop", "Shop", "RetailShop", "shop")
        });

        // DB-driven House-Hunting NL Amenity, Requirement, Unit & Letting Category Tokens (prefix '!' denotes exclusion token)
        AddGroup("HouseHuntingFeatureToken", new (string, string, string?, string?)[]
        {
            ("SingleBedroomAlias", "Single Bedroom Alias Keywords", "SingleBedroomAlias", "self contain,self-contain,studio,mini flat,miniflat"),
            ("BedroomUnitTokens", "Bedroom Count Unit Keywords", "BedroomUnitTokens", "bed,bedroom,bedrooms,br,brm,bdrm"),
            ("ToiletUnitTokens", "Toilet Count Unit Keywords", "ToiletUnitTokens", "toilet,toilets"),
            ("BudgetPrefixTokens", "Budget Prefix Keywords", "BudgetPrefixTokens", "under,below,max,budget,around,up to,₦,ngn"),
            ("BudgetMillionTokens", "Million Multiplier Keywords", "BudgetMillionTokens", "m,million"),
            ("BudgetThousandTokens", "Thousand Multiplier Keywords", "BudgetThousandTokens", "k,thousand"),
            ("Require24HrSecurity", "24/7 Gated Security Keywords", "Require24HrSecurity", "security,gated"),
            ("RequireBackupPower", "Backup Power Keywords", "RequireBackupPower", "power,24hr,24-hour,inverter,generator"),
            ("RequireParking", "Parking Keywords", "RequireParking", "parking,car"),
            ("RequireConstantWater", "Constant Water Keywords", "RequireConstantWater", "water,borehole"),
            ("RequireServiced", "Serviced Property Keywords", "RequireServiced", "serviced"),
            ("RequireFurnished", "Furnished Property Keywords", "RequireFurnished", "furnished,!unfurnished"),
            ("RequireNewlyBuilt", "Newly Built Keywords", "RequireNewlyBuilt", "newly built,brand new,new build"),
            ("RequireBoysQuarters", "Boys Quarters (BQ) Keywords", "RequireBoysQuarters", "bq,boys quarter,boy's quarter"),
            ("RequireAllRoomsEnSuite", "All Rooms En-Suite Keywords", "RequireAllRoomsEnSuite", "en-suite,ensuite,en suite"),
            ("RequirePrepaidMeter", "Prepaid Meter Keywords", "RequirePrepaidMeter", "prepaid"),
            ("RequireSolarInverter", "Solar / Inverter Keywords", "RequireSolarInverter", "solar,inverter"),
            ("RequireSwimmingPool", "Swimming Pool Keywords", "RequireSwimmingPool", "pool,swimming"),
            ("RequireGym", "Gym Keywords", "RequireGym", "gym,fitness"),
            ("RequireElevator", "Elevator / Lift Keywords", "RequireElevator", "elevator,lift"),
            ("RequirePetFriendly", "Pet Friendly Keywords", "RequirePetFriendly", "pet"),
            ("RequireVerifiedDirectLandlord", "Direct Landlord Keywords", "RequireVerifiedDirectLandlord", "direct landlord,no agent"),
            ("LettingCategoryCommercial", "Commercial Letting Keywords", "LettingCategory:CommercialRent", "office,shop,warehouse,commercial"),
            ("LettingCategoryShortLet", "Short-Let Keywords", "LettingCategory:ShortLet", "short let,shortlet"),
            ("RentFrequencyMonthly", "Monthly Rent Frequency Keywords", "RentFrequency:Monthly", "monthly,per month")
        });

        return items;
    }
}
